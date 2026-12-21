import { expect, test } from "vitest";
import { createWorker, type WorkerEnv } from "../src/app";
import { base64, derivePassword, PASSWORD_ITERATIONS } from "../src/password";
import {
    SESSION_COOKIE,
    SESSION_EPOCH_KEY,
    issueSession,
} from "../src/session";
import { memoryKV } from "./fixtures/memory-kv";

/**
 * Synthetic coverage for the security fixes: SEC-01 (no password echo), SEC-02
 * (a PIN write spends no budget), SEC-04 (registration needs a real session),
 * SEC-11 (`Sec-Fetch-Site` on writes), SEC-08 (HSTS) and session revocation via
 * `auth:epoch`.
 *
 * Everything is a fixture: the passwords, salts and ciphertexts below are test
 * values, and no request leaves this process.
 */

const origin = "https://worker.test";
const secret = "synthetic-session-signing-fixture";
const password = "synthetic login password";
const salt = new Uint8Array(16);
const hash = await derivePassword(password, salt);
const passwordHash = `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${base64(salt)}$${base64(new Uint8Array(hash))}`;

const zeros = (bytes: number) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes).fill(0)));

/** The payload a signed cookie carries, for asserting on its claims. */
const claimOf = (cookie: string) => {
    const payload = cookie.split("=")[1]!.split(".")[0]!;
    return JSON.parse(
        atob(payload.replaceAll("-", "+").replaceAll("_", "/")),
    ) as { epoch?: number; sub?: string };
};

const vaultId = crypto.randomUUID();
const envelope = {
    version: 1,
    vaultId,
    ciphertext: zeros(48),
    nonce: zeros(24),
    kdf: {
        algorithm: "argon2id",
        salt: zeros(16),
        opsLimit: 2,
        memLimit: 64 * 1024 * 1024,
    },
};
const device = zeros(32);
const marker = zeros(32);
const torig = { ciphertext: zeros(48), nonce: zeros(12) };
/**
 * Distinct 32-byte values. A base64 string of 32 zero bytes is 44 characters,
 * so these are spelled out: the last payload byte is what tells them apart.
 */
const value = (last: number) =>
    btoa(String.fromCharCode(...[...new Array<number>(31).fill(0), last]));
const pinName = value(4);
/** Tags that name no record. */
const miss = value(1);
const missAgain = value(2);
const otherName = value(3);
const pinBox = {
    salt: zeros(16),
    iterations: 600_000,
    ciphertext: zeros(48),
    nonce: zeros(24),
    aux: JSON.stringify({ stages: [] }),
    tag: pinName,
    gen: zeros(32),
};

function fixture() {
    const kv = memoryKV();
    const env: WorkerEnv = {
        APP_NAME: "Auth Workers",
        ALLOW_REGISTRATION: "false",
        ADMIN_USERNAME: "alone",
        ADMIN_PASSWORD_HASH: passwordHash,
        SESSION_SECRET: secret,
        AUTH_KV: kv.AUTH_KV,
    };
    const worker = createWorker();
    const session = async () =>
        `${SESSION_COOKIE}=${await issueSession("alone", secret, (kv.json(SESSION_EPOCH_KEY) as number | null) ?? 0)}`;
    const send = async (
        path: string,
        method = "GET",
        data?: object,
        headers: Record<string, string> = {},
    ) => {
        const response = await worker.fetch(
            new Request(`${origin}/api/v1${path}`, {
                method,
                headers: {
                    Origin: origin,
                    "Content-Type": "application/json",
                    Cookie: await session(),
                    ...headers,
                },
                body: data === undefined ? undefined : JSON.stringify(data),
            }),
            env,
            {} as ExecutionContext,
        );
        return {
            status: response.status,
            headers: response.headers,
            body: (await response.json()) as {
                success: boolean;
                data?: Record<string, unknown>;
                error?: Record<string, unknown>;
            },
        };
    };
    const login = async () =>
        worker.fetch(
            new Request(`${origin}/api/v1/auth/login`, {
                method: "POST",
                headers: { Origin: origin, "Content-Type": "application/json" },
                body: JSON.stringify({ username: "alone", password }),
            }),
            env,
            {} as ExecutionContext,
        );
    const register = (headers: Record<string, string> = { "x-auth-workers-session": "admin" }) =>
        send("/vault/unlock", "POST", { account: device, device, marker, torig }, headers);
    const savePin = (name = pinName) =>
        send("/vault/pin", "PUT", {
            device,
            name,
            torig,
            kdf: { salt: pinBox.salt, iterations: pinBox.iterations },
            pin: { ...pinBox, tag: name },
        });
    const initialized = async () => {
        expect((await send("/vault/init", "POST", { envelope })).status).toBe(201);
        return kv;
    };
    return { send, login, register, savePin, initialized, kv, env };
}

/* -------------------------------------------------------------------------- */
/* SEC-01                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-01: the session endpoint never hands a password back", async () => {
    const { send } = fixture();
    // A caller that offers its password as a proof header gets the session and
    // the public salt, and nothing else.
    const response = await send("/auth/session", "GET", undefined, {
        "x-auth-workers-proof": password,
    });
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
        username: "alone",
        expiresAt: expect.any(String),
    });
    expect(JSON.stringify(response.body)).not.toContain(password);
    expect(response.body.data).not.toHaveProperty("password");

    // The same holds once a login has filed the account record, which is the
    // state where the old code answered with the echoed proof.
    const signedIn = await fixture();
    await signedIn.login();
    const session = await signedIn.send("/auth/session", "GET", undefined, {
        "x-auth-workers-proof": password,
    });
    expect(session.status).toBe(200);
    expect(JSON.stringify(session.body)).not.toContain(password);
    expect(session.body.data).toMatchObject({ kdf: expect.any(Object) });
});

test("SEC-01: a login still works and the account kdf is what KV stored", async () => {
    const { login, send, kv } = fixture();
    expect((await login()).status).toBe(200);
    const record = kv.json("auth:account") as {
        kdf: { salt: string; iterations: number };
        verifier: string;
    };
    expect(record.verifier).not.toContain(password);
    const session = await send("/auth/session");
    expect(session.body.data).toMatchObject({ kdf: record.kdf });
});

/* -------------------------------------------------------------------------- */
/* SEC-04                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-04: device registration without a session is 401, with one it files the row", async () => {
    const { register, send, kv, initialized } = fixture();
    await initialized();
    const store = kv.store;
    // The session header alone proves nothing.
    const anonymous = await register({ "x-auth-workers-session": "admin", Cookie: "" });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error).toMatchObject({ code: "UNAUTHORIZED" });
    expect(store.has(`vault:device:${device}`)).toBe(false);

    const signed = await register();
    expect(signed.status).toBe(200);
    expect(signed.body.data).toMatchObject({ device: { device, marker } });
    expect(store.has(`vault:device:${device}`)).toBe(true);
    // The init record lives in the same store, so the comparison above is about
    // the row and not about a missing vault.
    expect(store.has("vault:meta")).toBe(true);
    expect((await send("/vault/status")).status).toBe(200);
});

/* -------------------------------------------------------------------------- */
/* SEC-11                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-11: a write with Sec-Fetch-Site cross-site is refused, same-origin passes", async () => {
    const { send, initialized } = fixture();
    await initialized();
    const patch = { displayName: "Synthetic" };
    expect(
        (await send("/vault/meta", "PATCH", patch, { "Sec-Fetch-Site": "cross-site" })).status,
    ).toBe(403);
    expect(
        (await send("/vault/meta", "PATCH", patch, { "Sec-Fetch-Site": "same-site" })).status,
    ).toBe(403);
    expect(
        (await send("/vault/meta", "PATCH", patch, { "Sec-Fetch-Site": "same-origin" })).status,
    ).toBe(200);
    // `none` is a navigation or a typed URL: no initiating site, so it is what a
    // browser sends for a request the user made on purpose.
    expect(
        (await send("/vault/meta", "PATCH", { note: "typed" }, { "Sec-Fetch-Site": "none" })).status,
    ).toBe(200);
    // A client that does not send the header at all keeps working.
    expect((await send("/vault/meta", "PATCH", { note: "cli" })).status).toBe(200);
});

/* -------------------------------------------------------------------------- */
/* SEC-02                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-02: writing a PIN neither resets the account budget nor the device budget", async () => {
    const { send, register, savePin, initialized } = fixture();
    const kv = await initialized();
    await register();
    // Two misses on the account, one of them also on this device.
    for (const tag of [miss, missAgain]) {
        const miss = await send("/vault/pin", "POST", { device, tag });
        expect(miss.status).toBe(401);
    }
    const before = {
        account: kv.json("vault:accountguess") as Record<string, number>,
        device: kv.json(`vault:deviceguess:${device}`) as Record<string, number>,
    };
    expect(before.account.remaining).toBe(8);
    expect(before.device.remaining).toBe(18);

    expect((await savePin()).status).toBe(200);

    // A record was filed, and the budgets are exactly where the misses left them.
    expect(kv.store.has(`vault:pin:${device}:${pinName}`)).toBe(true);
    expect(kv.json("vault:accountguess")).toEqual(before.account);
    expect(kv.json(`vault:deviceguess:${device}`)).toEqual(before.device);

    // The reset that would matter is the one an attacker could loop: another
    // write after more misses must not clear them either.
    expect((await send("/vault/pin", "POST", { device, tag: miss })).status).toBe(401);
    expect((await savePin(missAgain)).status).toBe(200);
    expect((kv.json("vault:accountguess") as { remaining: number }).remaining).toBe(7);
});

test("SEC-02: a registration-shaped PIN write cannot clear the budgets either", async () => {
    const { send, register, savePin, initialized } = fixture();
    const kv = await initialized();
    await register();
    await savePin();
    // One miss on each counter.
    expect((await send("/vault/pin", "POST", { device, tag: miss })).status).toBe(401);

    // Everything a write needs is public: the name is the tag, the device is the
    // name `/vault/security` publishes. That is exactly why a write must not be
    // able to reset anything.
    const fresh = otherName;
    const write = await send("/vault/pin", "PUT", {
        device,
        name: fresh,
        torig,
        kdf: { salt: pinBox.salt, iterations: pinBox.iterations },
        pin: { ...pinBox, tag: fresh },
    });
    expect(write.status).toBe(200);
    expect(fresh).not.toBe(miss);
    expect((kv.json("vault:accountguess") as { remaining: number }).remaining).toBe(9);
    expect((kv.json(`vault:deviceguess:${device}`) as { remaining: number }).remaining).toBe(19);

    // And the cleared budgets are still clear of the reset: a correct read is
    // the only thing that refills them.
    expect((await send("/vault/pin", "POST", { device, tag: fresh })).status).toBe(200);
    expect((kv.json("vault:accountguess") as { remaining: number }).remaining).toBe(10);
});

test("SEC-02: the budgets survive every other write on the same device", async () => {
    const { send, register, savePin, initialized } = fixture();
    const kv = await initialized();
    await register();
    await savePin();
    expect((await send("/vault/pin", "POST", { device, tag: miss })).status).toBe(401);
    const account = kv.json("vault:accountguess");
    const perDevice = kv.json(`vault:deviceguess:${device}`);
    // Unlock state and metadata writes touch other records entirely.
    expect((await send("/vault/unlock", "PUT", { device, unlocked: true })).status).toBe(200);
    expect((await send("/vault/meta", "PATCH", { displayName: "x" })).status).toBe(200);
    expect(kv.json("vault:accountguess")).toEqual(account);
    expect(kv.json(`vault:deviceguess:${device}`)).toEqual(perDevice);
});

/* -------------------------------------------------------------------------- */
/* SEC-08                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-08: API responses carry HSTS, and so do documents from the assets binding", async () => {
    const { send } = fixture();
    const health = await send("/health");
    expect(health.headers.get("Strict-Transport-Security")).toBe("max-age=63072000");

    const assets = {
        fetch: async () =>
            new Response("<html>ok</html>", {
                status: 200,
                headers: { "Content-Type": "text/html; charset=utf-8" },
            }),
    };
    const worker = createWorker();
    const page = await worker.fetch(
        new Request(`${origin}/unlock`),
        {
            APP_NAME: "Auth Workers",
            ALLOW_REGISTRATION: "false",
            ASSETS: assets,
        },
        {} as ExecutionContext,
    );
    expect(page.headers.get("Strict-Transport-Security")).toBe("max-age=63072000");
    expect(page.headers.get("X-Frame-Options")).toBe("DENY");
    expect(await page.text()).toBe("<html>ok</html>");
});

/* -------------------------------------------------------------------------- */
/* Session revocation                                                         */
/* -------------------------------------------------------------------------- */

test("sign-out revokes the cookie it was called with, and the next login works", async () => {
    const { login, send, kv } = fixture();
    const first = await login();
    expect(first.status).toBe(200);
    const oldCookie = first.headers.get("Set-Cookie")!.split(";")[0]!;

    // The old cookie works before the sign-out.
    expect(
        (await send("/auth/session", "GET", undefined, { Cookie: oldCookie })).status,
    ).toBe(200);

    const logout = await send("/auth/logout", "POST", undefined, { Cookie: oldCookie });
    expect(logout.status).toBe(200);
    expect(kv.json(SESSION_EPOCH_KEY)).toBe(1);

    // Replaying it after the sign-out no longer reaches the vault.
    const replay = await send("/auth/session", "GET", undefined, { Cookie: oldCookie });
    expect(replay.status).toBe(401);
    expect(replay.body.error).toMatchObject({ code: "UNAUTHORIZED" });
    expect(
        (await send("/vault/status", "GET", undefined, { Cookie: oldCookie })).status,
    ).toBe(401);

    // Signing in again mints a cookie for the new generation. Two tokens minted
    // in the same second are identical by construction, so the claim is what is
    // compared, not the string.
    const second = await login();
    expect(second.status).toBe(200);
    const newCookie = second.headers.get("Set-Cookie")!.split(";")[0]!;
    expect(claimOf(newCookie)).toMatchObject({ epoch: 1 });
    expect(claimOf(oldCookie)).toMatchObject({ epoch: 0 });
    expect(
        (await send("/auth/session", "GET", undefined, { Cookie: newCookie })).status,
    ).toBe(200);
});

test("a cookie minted before the epoch existed keeps working until it expires", async () => {
    const { send } = fixture();
    // No epoch claim: the shape an already-signed-in browser holds.
    const legacy = `${SESSION_COOKIE}=${await issueSession("alone", secret)}`;
    expect((await send("/auth/session", "GET", undefined, { Cookie: legacy })).status).toBe(200);
});

test("a sign-out that cannot bump the epoch fails closed and keeps the cookie valid", async () => {
    const { login, send, kv } = fixture();
    const first = await login();
    const cookie = first.headers.get("Set-Cookie")!.split(";")[0]!;
    kv.failNextWriteOf(SESSION_EPOCH_KEY);
    const logout = await send("/auth/logout", "POST", undefined, { Cookie: cookie });
    expect(logout.status).toBe(503);
    expect(logout.body.error).toMatchObject({ code: "LOGOUT_UNAVAILABLE" });
    // No new Set-Cookie: the browser keeps the cookie it had, which still works,
    // so the answer is honest about nothing having been revoked.
    expect(logout.headers.get("Set-Cookie")).toBeNull();
    expect((await send("/auth/session", "GET", undefined, { Cookie: cookie })).status).toBe(200);
});

test("an epoch cookie is refused with 503 while KV cannot say which epoch is current", async () => {
    const { login, send, kv } = fixture();
    const first = await login();
    const cookie = first.headers.get("Set-Cookie")!.split(";")[0]!;
    kv.failNextReadOf(SESSION_EPOCH_KEY);
    const response = await send("/auth/session", "GET", undefined, { Cookie: cookie });
    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({ code: "SESSION_UNAVAILABLE" });
    // The read failed once; the next request is answered normally.
    expect((await send("/auth/session", "GET", undefined, { Cookie: cookie })).status).toBe(200);
});

test("a cookie whose epoch is ahead of KV is refused like a revoked one", async () => {
    const { send, kv } = fixture();
    kv.store.set(SESSION_EPOCH_KEY, "3");
    const stale = `${SESSION_COOKIE}=${await issueSession("alone", secret, 2)}`;
    expect((await send("/auth/session", "GET", undefined, { Cookie: stale })).status).toBe(401);
    const current = `${SESSION_COOKIE}=${await issueSession("alone", secret, 3)}`;
    expect((await send("/auth/session", "GET", undefined, { Cookie: current })).status).toBe(200);
});

test("a wrong password never mints a session cookie", async () => {
    const { env } = fixture();
    const worker = createWorker();
    const attempt = await worker.fetch(
        new Request(`${origin}/api/v1/auth/login`, {
            method: "POST",
            headers: { Origin: origin, "Content-Type": "application/json" },
            body: JSON.stringify({ username: "alone", password: "wrong" }),
        }),
        env,
        {} as ExecutionContext,
    );
    expect(attempt.status).toBe(401);
    expect(attempt.headers.get("Set-Cookie")).toBeNull();
});

test("the epoch reader tolerates a KV that holds something unexpected", async () => {
    const { send, kv } = fixture();
    kv.store.set(SESSION_EPOCH_KEY, JSON.stringify({ not: "a number" }));
    // A malformed record reads as generation 0, so a cookie minted at 0 still
    // works instead of locking the administrator out.
    const cookie = `${SESSION_COOKIE}=${await issueSession("alone", secret, 0)}`;
    expect((await send("/auth/session", "GET", undefined, { Cookie: cookie })).status).toBe(200);
});

