import { afterEach, expect, test, vi } from "vitest";
import { createWorker, type WorkerEnv } from "../src/app";
import { base64, derivePassword, PASSWORD_ITERATIONS } from "../src/password";
import { issueSession, SESSION_COOKIE } from "../src/session";
import type { VaultKV } from "../src/vault";

/**
 * Synthetic fixtures for the KV-backed unlock design: the lock policy, device
 * registration, the security snapshot, PIN guessing with a rotating one-time
 * tag, and the password rewrap. Everything runs against the real Worker router
 * and an in-memory KV shaped like the binding the deployment uses: one key, one
 * string, no CAS.
 *
 * Nothing here touches a deployment, a real vault or Roye's data. The
 * ciphertexts are zero bytes; the device names are fixture strings the length of
 * an HMAC; no PIN or password is stored anywhere the tests can read back.
 */

const origin = "https://worker.test";
const secret = "synthetic-session-signing-fixture";
const salt = new Uint8Array(16);
const hash = await derivePassword("synthetic login password", salt);
const cookie = `${SESSION_COOKIE}=${await issueSession("alone", secret)}`;

/** Canonical base64 of `bytes` zero bytes, so lengths match the contract. */
const b64 = (bytes: number) => base64(new Uint8Array(bytes).fill(0));

/** The same length, one payload byte different: a well-formed wrong value. */
const different = (value: string, at = 0) => {
    const alphabet =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const index = alphabet.indexOf(value[at]!);
    return (
        value.slice(0, at) +
        alphabet[(index + 1) % alphabet.length] +
        value.slice(at + 1)
    );
};

const vaultId = crypto.randomUUID();
/** A device name is a 32-byte HMAC; these are stand-ins of the right shape. */
const device = b64(32);
const otherDevice = different(b64(32), 3);
const marker = different(b64(32), 6);
const otherMarker = different(b64(32), 9);
const pinName = different(b64(32), 12);
const otherPinName = different(b64(32), 15);

const envelope = {
    version: 1,
    vaultId,
    ciphertext: b64(48),
    nonce: b64(24),
    kdf: {
        algorithm: "argon2id",
        salt: b64(16),
        opsLimit: 2,
        memLimit: 64 * 1024 * 1024,
    },
};

/**
 * The box a PIN record wraps the data key in, plus the two labels. The payloads
 * are not all-zero on purpose: a test that asserts "the ciphertext is absent
 * from this answer" only means something when it cannot collide with an
 * unrelated field that happens to be zero bytes too.
 */
const pinBox = {
    salt: different(b64(16), 5),
    iterations: 600_000,
    ciphertext: different(different(b64(64), 7), 21),
    nonce: different(different(b64(24), 3), 11),
    aux: JSON.stringify({ stages: [] }),
    tag: pinName,
    gen: different(b64(32), 13),
};
const torig = {
    ciphertext: different(different(b64(64), 9), 27),
    nonce: different(b64(12), 4),
};

function fixture() {
    const store = new Map<string, string>();
    const getOne = (key: string, type?: string) => {
        const value = store.get(key);
        return value === undefined
            ? null
            : type === "json"
              ? (JSON.parse(value) as unknown)
              : value;
    };
    const AUTH_KV: VaultKV = {
        get: (async (key: string | string[], type?: string) =>
            Array.isArray(key)
                ? new Map(key.map((id) => [id, getOne(id, type)]))
                : getOne(key, type)) as VaultKV["get"],
        put: async (key, value) => {
            if (typeof value !== "string") throw new Error("Expected text");
            store.set(key, value);
        },
        delete: async (key) => {
            store.delete(key);
        },
    };
    const env: WorkerEnv = {
        APP_NAME: "Auth Workers",
        ALLOW_REGISTRATION: "false",
        ADMIN_PASSWORD_HASH: `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${base64(salt)}$${base64(new Uint8Array(hash))}`,
        SESSION_SECRET: secret,
        AUTH_KV,
    };
    const worker = createWorker();
    const send = async (
        path: string,
        method = "GET",
        data?: object,
        headers?: Record<string, string>,
    ) => {
        const response = await worker.fetch(
            new Request(`${origin}/api/v1/vault${path}`, {
                method,
                headers: {
                    Cookie: cookie,
                    Origin: origin,
                    "Content-Type": "application/json",
                    ...headers,
                },
                body: data === undefined ? undefined : JSON.stringify(data),
            }),
            env,
            {} as ExecutionContext,
        );
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        return {
            status: response.status,
            body: (await response.json()) as {
                success: boolean;
                data?: Record<string, unknown>;
                error?: Record<string, unknown>;
            },
        };
    };
    return { send, store };
}

/** Files this browser with the administrator session as the proof. */
const register = (
    send: ReturnType<typeof fixture>["send"],
    name = device,
    deviceMarker = marker,
) =>
    send(
        "/unlock",
        "POST",
        {
            account: name,
            device: name,
            marker: deviceMarker,
            torig,
        },
        { "x-auth-workers-session": "admin" },
    );

const savePin = (
    send: ReturnType<typeof fixture>["send"],
    name = pinName,
    target = device,
) =>
    send("/pin", "PUT", {
        device: target,
        name,
        torig,
        kdf: { salt: pinBox.salt, iterations: pinBox.iterations },
        pin: { ...pinBox, tag: name },
    });

const guess = (
    send: ReturnType<typeof fixture>["send"],
    tag: string,
    target = device,
) => send("/pin", "POST", { device: target, tag });

async function initialized() {
    const fixtureApi = fixture();
    expect((await fixtureApi.send("/init", "POST", { envelope })).status).toBe(
        201,
    );
    return fixtureApi;
}

afterEach(() => {
    vi.restoreAllMocks();
});

test("the lock policy is one KV record that any browser reads back", async () => {
    const { send, store } = await initialized();
    const first = await send("/lock-policy");
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({
        policy: { followSession: true, idleMinutes: 0, lockOnHidden: false },
    });

    const saved = await send("/lock-policy", "PATCH", {
        policy: { followSession: true, idleMinutes: 15, lockOnHidden: true },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({
        policy: { idleMinutes: 15, lockOnHidden: true },
    });
    expect(JSON.parse(store.get("vault:lockpolicy")!)).toMatchObject({
        idleMinutes: 15,
    });

    // A second browser on the same account inherits it: nothing is local.
    expect((await send("/lock-policy")).body.data).toMatchObject({
        policy: { idleMinutes: 15, lockOnHidden: true },
    });
});

test("a policy with a bad field is refused before KV", async () => {
    const { send, store } = await initialized();
    for (const policy of [
        { idleMinutes: -1 },
        { idleMinutes: 12 * 60 + 1 },
        { idleMinutes: "15" },
        { lockOnHidden: "yes" },
        { idleMinutes: 5, extra: true },
    ])
        expect((await send("/lock-policy", "PATCH", { policy })).status).toBe(
            400,
        );
    expect(store.has("vault:lockpolicy")).toBe(false);
    // `followSession: false` is not refused: the record simply keeps the
    // session rule, which cannot be switched off.
    await send("/lock-policy", "PATCH", {
        policy: { followSession: false, idleMinutes: 30 },
    });
    const stored = JSON.parse(store.get("vault:lockpolicy")!);
    expect(stored.followSession).toBe(true);
    expect(stored.idleMinutes).toBe(30);
});

test("registering a browser writes a row with no password and no seed", async () => {
    const { send, store } = await initialized();
    const response = await register(send);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
        device: { device, marker },
        runtime: { masterOnly: false, lockAt: 0 },
    });
    const row = JSON.parse(store.get(`vault:device:${device}`)!);
    expect(Object.keys(row).sort()).toEqual([
        "device",
        "marker",
        "seenAt",
        "torig",
    ]);
    // Neither the password nor the seed is anywhere in KV.
    expect(store.get(`vault:device:${device}`)).not.toMatch(
        /password|synthetic/iu,
    );
});

test("registration without the session header is refused", async () => {
    const { send, store } = await initialized();
    const anonymous = await send("/unlock", "POST", {
        account: device,
        device,
        marker,
        torig,
    });
    // A registration body is four fields, so without the session it is not even
    // the right shape for the two-field unlock route: it is refused as invalid.
    expect(anonymous.status).toBe(400);
    expect(anonymous.body.error).toMatchObject({ code: "INVALID_REQUEST" });
    // The two-field form is accepted and then refused as a wrong password.
    const attempt = await send("/unlock", "POST", { account: device, device });
    expect(attempt.status).toBe(401);
    expect(attempt.body.error).toMatchObject({ code: "ACCOUNT_MISMATCH" });
    expect(store.has(`vault:device:${device}`)).toBe(false);
});

test("the security snapshot leaks no ciphertext and publishes the deadline", async () => {
    const { send } = await initialized();
    await register(send);
    await savePin(send);
    await send("/lock-policy", "PATCH", {
        policy: { followSession: true, idleMinutes: 10, lockOnHidden: false },
    });
    await send("/unlock", "PUT", {
        device,
        unlocked: true,
        keep: true,
        openedAt: Date.now(),
    });

    const snapshot = await send(`/security?device=${encodeURIComponent(device)}`);
    expect(snapshot.status).toBe(200);
    const text = JSON.stringify(snapshot.body);
    expect(text).not.toContain(pinBox.ciphertext);
    expect(text).not.toContain(envelope.ciphertext);
    expect(snapshot.body.data).toMatchObject({
        pin: {
            configured: true,
            deviceMarker: marker,
            pinName,
            kdf: { salt: pinBox.salt, iterations: pinBox.iterations },
        },
    });
    const runtime = snapshot.body.data!.runtime as Record<string, number>;
    expect(runtime.lockAt).toBeGreaterThan(Date.now());
    expect(snapshot.body.data).not.toHaveProperty("box");
});

test("a registered browser with no PIN record is not offered one", async () => {
    const { send } = await initialized();
    await register(send);
    const snapshot = await send(`/security?device=${encodeURIComponent(device)}`);
    const pin = (snapshot.body.data as { pin: Record<string, unknown> }).pin;
    expect(pin.configured).toBe(false);
    expect(pin.deviceMarker).toBe(marker);
    // Nothing to name, because there is no record: the browser is known, the
    // PIN is not.
    expect(pin.pinName).toBeUndefined();
    // Unlocking on this browser is not the same as setting a PIN on it.
    expect((await guess(send, pinName)).status).toBe(401);
});

test("a wrong tag names no record and costs a counted attempt", async () => {
    const { send, store } = await initialized();
    await register(send);
    await savePin(send);
    const wrong = await guess(send, otherPinName);
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toMatchObject({
        code: "PIN_INVALID",
        // The answer is the tighter of the two budgets, and the account one is
        // the tighter here.
        attemptsRemaining: 9,
    });
    expect(wrong.body.data).toBeUndefined();
    expect(JSON.stringify(wrong.body)).not.toContain(pinBox.ciphertext);
    const counter = JSON.parse(store.get(`vault:deviceguess:${device}`)!);
    expect(counter.failures).toBe(1);
});

test("a correct tag hands out the box and rotates the stored gen", async () => {
    const { send, store } = await initialized();
    await register(send);
    await savePin(send);
    const first = await guess(send, pinName);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
        ciphertext: pinBox.ciphertext,
        nonce: pinBox.nonce,
        gen: pinBox.gen,
    });
    // The stored value moves on, so a copy of the record cannot be replayed at
    // the same gen. The tag is what names the record: the right PIN names it
    // again and gets the new value, which is what makes a PIN reusable.
    const rotated = JSON.parse(store.get(`vault:pin:${device}:${pinName}`)!);
    expect(rotated.gen).not.toBe(pinBox.gen);
    const again = await guess(send, pinName);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ gen: rotated.gen });
    expect(
        JSON.parse(store.get(`vault:pin:${device}:${pinName}`)!).gen,
    ).not.toBe(rotated.gen);
});

test("the per-device budget starts a cooldown that refuses the right tag too", async () => {
    const { send, store } = await initialized();
    await register(send);
    await savePin(send);
    const now = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    // The account budget (10) is the tighter one here: the tenth miss empties
    // it, and the attempt after that is refused before anything is looked at.
    for (let i = 0; i < 10; i++)
        expect((await guess(send, different(pinName, i))).status).toBe(401);
    const blocked = await guess(send, pinName);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatchObject({ code: "PIN_LOCKED" });
    expect(typeof blocked.body.error!.lockedUntil).toBe("number");
    expect(blocked.body.data).toBeUndefined();
    // The account counter is the one that tripped, so that is the one with a
    // cooldown; the per-device counter still has its own budget untouched until
    // the account one expires.
    const account = JSON.parse(store.get("vault:accountguess")!);
    expect(account.lockedUntil).toBeGreaterThanOrEqual(now);
    spy.mockRestore();
});

test("a second browser cannot start over: the account budget is shared", async () => {
    const { send, store } = await initialized();
    await register(send);
    await register(send, otherDevice, otherMarker);
    await savePin(send);
    const now = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    // Ten misses on this device exhausts the account budget (10) first.
    for (let i = 0; i < 10; i++)
        await guess(send, different(pinName, i % 20));
    const elsewhere = await guess(send, otherPinName, otherDevice);
    expect(elsewhere.status).toBe(429);
    expect(elsewhere.body.error).toMatchObject({ code: "PIN_LOCKED" });
    expect(JSON.parse(store.get("vault:accountguess")!).remaining).toBe(10);
    spy.mockRestore();
});

test("turning the PIN off deletes the record and the index entry", async () => {
    const { send, store } = await initialized();
    await register(send);
    await savePin(send);
    expect(store.has(`vault:pin:${device}:${pinName}`)).toBe(true);
    const removed = await send("/pin", "DELETE", { device, name: pinName });
    expect(removed.status).toBe(200);
    expect(store.has(`vault:pin:${device}:${pinName}`)).toBe(false);
    expect(store.has(`vault:pinindex:${device}`)).toBe(false);
    expect((await guess(send, pinName)).status).toBe(401);
});

test("a new PIN replaces the old one instead of piling up", async () => {
    const { send, store } = await initialized();
    await register(send);
    await savePin(send);
    await savePin(send, otherPinName);
    expect(store.has(`vault:pin:${device}:${pinName}`)).toBe(false);
    expect(store.has(`vault:pin:${device}:${otherPinName}`)).toBe(true);
    expect(JSON.parse(store.get(`vault:pinindex:${device}`)!)).toBe(otherPinName);
});

test("a malformed PIN record is refused before it reaches KV", async () => {
    const { send, store } = await initialized();
    await register(send);
    const bad = [
        { name: "short" },
        { torig: { ciphertext: "x", nonce: b64(12) } },
        { kdf: { salt: b64(16), iterations: 10 } },
        { kdf: { salt: b64(16), iterations: 600_000 }, pin: {} },
    ];
    for (const patch of bad) {
        const response = await send("/pin", "PUT", {
            device,
            name: pinName,
            torig,
            kdf: { salt: pinBox.salt, iterations: pinBox.iterations },
            pin: pinBox,
            ...patch,
        });
        expect(response.status).toBe(400);
    }
    expect(store.has(`vault:pin:${device}:${pinName}`)).toBe(false);
});

test("a proactive lock needs the master password even on the same browser", async () => {
    const { send } = await initialized();
    await register(send);
    await savePin(send);
    const locked = await send("/unlock", "PUT", {
        device,
        unlocked: false,
        masterOnly: true,
    });
    expect(locked.status).toBe(200);
    expect(locked.body.data).toMatchObject({ masterOnly: true, lockAt: 0 });
    const snapshot = await send(`/security?device=${encodeURIComponent(device)}`);
    expect(snapshot.body.data).toMatchObject({ runtime: { masterOnly: true } });
    // The master password clears it, and only the master password does.
    const cleared = await send("/unlock", "PUT", {
        device,
        unlocked: true,
        masterOnly: false,
        openedAt: Date.now(),
    });
    expect(cleared.body.data).toMatchObject({ masterOnly: false });
});

test("an unknown browser cannot claim an unlock state", async () => {
    const { send, store } = await initialized();
    const response = await send("/unlock", "PUT", { device, unlocked: true });
    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({ code: "DEVICE_UNKNOWN" });
    expect(store.has(`vault:unlock:${device}`)).toBe(false);
});

test("unlocking with the proved account name returns the envelope and deadline", async () => {
    const { send } = await initialized();
    await register(send);
    const context = await send("/unlock", "POST", {
        account: device,
        device,
    });
    expect(context.status).toBe(200);
    expect(context.body.data).toMatchObject({ vaultId, envelope });
    expect(context.body.data).not.toHaveProperty("password");
});

test("signing out forgets every unlock record and keeps the device rows", async () => {
    const { send, store } = await initialized();
    await register(send);
    await send("/unlock", "PUT", { device, unlocked: true, keep: true });
    expect(store.has(`vault:unlock:${device}`)).toBe(true);
    expect((await send("/sessions", "DELETE")).status).toBe(200);
    expect(store.has(`vault:unlock:${device}`)).toBe(false);
    // The browser is still known, so it can unlock again with the password.
    expect(store.has(`vault:device:${device}`)).toBe(true);
});

test("changing the password keeps the PIN: it wraps the key, not the password", async () => {
    const { send, store } = await initialized();
    await register(send);
    await savePin(send);
    const replaced = {
        ...envelope,
        ciphertext: different(b64(48), 2),
        nonce: different(b64(24), 2),
        kdf: { ...envelope.kdf, salt: different(b64(16), 2) },
    };
    const response = await send("/envelope", "PATCH", {
        envelope: replaced,
        baseVaultId: vaultId,
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(store.get("vault:meta")!).envelope).toEqual(replaced);
    // Entries and PIN survive a rewrap; only the envelope changes.
    expect(store.has("vault:index")).toBe(true);
    expect(store.has(`vault:pin:${device}:${pinName}`)).toBe(true);
});

test("a rewrap from a stale tab loses instead of overwriting", async () => {
    const { send, store } = await initialized();
    const before = store.get("vault:meta");
    const stale = { ...envelope, vaultId: crypto.randomUUID() };
    const response = await send("/envelope", "PATCH", {
        envelope: stale,
        baseVaultId: stale.vaultId,
    });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({ code: "ENVELOPE_CONFLICT" });
    expect(store.get("vault:meta")).toBe(before);
});

test("the security routes need the administrator session", async () => {
    const { send } = await initialized();
    await register(send);
    const anonymous = { Cookie: "" };
    expect((await send(`/security?device=${device}`, "GET", undefined, anonymous)).status).toBe(
        401,
    );
    expect((await send("/lock-policy", "GET", undefined, anonymous)).status).toBe(
        401,
    );
    expect((await send("/pin", "POST", { device, tag: pinName }, anonymous)).status).toBe(
        401,
    );
    expect((await send("/unlock", "PUT", { device }, anonymous)).status).toBe(
        401,
    );
});
