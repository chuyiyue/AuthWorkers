import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildImportPlan, MAX_IMPORT_ENTRIES } from "../src/services/auth-workers/export/import-plan";
import { entryOtp, fakeWorker, newState, memoryStorage, seededVault } from "./fixtures/vault-worker";

/**
 * Synthetic coverage for the browser-side security fixes: SEC-01 (the page never
 * sends its password to the session endpoint and adopts the public salt), SEC-06
 * (no Ente binding in `localStorage`, and old copies are deleted), SEC-03 (a new
 * PIN box carries the higher work factor while an old box still opens) and
 * SEC-12 (an import is capped and pruned to known fields).
 *
 * Passwords, PINs and ciphertexts are fixtures; several tests assert on the
 * requests the client *did not* make, which is the point of the fix.
 */

const password = "synthetic master password";
const pin = "2468";
const origin = "https://auth.test";

let local: ReturnType<typeof memoryStorage>;
let session: ReturnType<typeof memoryStorage>;

beforeEach(() => {
    local = memoryStorage();
    session = memoryStorage();
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);
    vi.stubGlobal("window", {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { visibilityState: "visible" });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

/** Records every request the page makes, and answers with a canned envelope. */
const captureFetch = (answer: (url: string, init?: RequestInit) => unknown) => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, ...(init && { init }) });
        return Response.json({ success: true, data: answer(url, init) });
    });
    vi.stubGlobal("fetch", fetch);
    return calls;
};

/* -------------------------------------------------------------------------- */
/* SEC-01                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-01: the session check sends no password and adopts the public salt", async () => {
    const kdf = { salt: btoa("0123456789abcdef"), iterations: 600_000 };
    const calls = captureFetch(() => ({ username: "alone", kdf }));
    const { getAdminSession } = await import(
        "../src/components/auth-workers/api"
    );
    // A password the page holds, from a previous sign-in on this page load.
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    vault.startSession({ password });

    const session = await getAdminSession();
    expect(session).toEqual({ username: "alone", kdf });

    const [call] = calls;
    expect(call?.url).toBe("/api/v1/auth/session");
    expect(call?.init?.body).toBeUndefined();
    // No header carries the password: not the removed proof header, and not any
    // other one.
    const headers = JSON.stringify(call?.init?.headers ?? {});
    expect(headers).not.toContain(password);
    expect(headers.toLowerCase()).not.toContain("proof");
    expect(headers).not.toContain("x-auth-workers");
});

test("SEC-01: the client has no password field to adopt from the answer", async () => {
    // The Worker no longer sends one; a client that still looked for it would
    // silently overwrite the held password with `undefined`.
    captureFetch(() => ({ username: "alone", password: "should-be-ignored" }));
    const { getAdminSession } = await import(
        "../src/components/auth-workers/api"
    );
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    vault.startSession({ password });
    await getAdminSession();
    expect(vault.heldVaultPassword()).toBe(password);
});

/* -------------------------------------------------------------------------- */
/* SEC-06                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-06: nothing writes an Ente session to localStorage, and old copies are purged", async () => {
    const stale = "auth-workers:ente-session:8f1c:0d2e";
    local.setItem(stale, JSON.stringify({ ciphertext: "A", nonce: "B" }));
    // A browser that already signed in once, with an Ente source bound through
    // the KV path: opening it must not create a local copy.
    const state = newState();
    const seeded = await seededVault(password);
    state.vault = seeded.vault as unknown as ReturnType<typeof newState>["vault"];
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));

    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    vault.startSession({ password });
    expect(local.getItem(stale)).toBeNull();
    await vault.unlock(password);

    // Still nothing: the only storage the vault touches is KV.
    expect([...local.raw.keys()]).toEqual([]);
    expect([...session.raw.keys()]).toEqual([]);

    vault.endSession();
    expect([...local.raw.keys()]).toEqual([]);
});

test("SEC-06: sign-out clears a local binding left by an older version", async () => {
    const stale = "auth-workers:ente-session:8f1c:0d2e";
    local.setItem(stale, "{}");
    const state = newState();
    const seeded = await seededVault(password);
    state.vault = seeded.vault as unknown as ReturnType<typeof newState>["vault"];
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    vault.startSession({ password });
    expect(local.getItem(stale)).toBeNull();
    vault.endSession();
    expect(local.getItem(stale)).toBeNull();
});

/* -------------------------------------------------------------------------- */
/* SEC-03 / SEC-09                                                            */
/* -------------------------------------------------------------------------- */

test("SEC-03: a new PIN box carries the higher work factor and still opens", async () => {
    const state = newState();
    const seeded = await seededVault(password);
    state.vault = seeded.vault as unknown as ReturnType<typeof newState>["vault"];
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    const pinModule = await import(
        "../src/services/auth-workers/vault/pin"
    );
    vault.startSession({ password });
    await vault.unlock(password);
    await vault.setPin(pin);

    const [box] = [...state.pins.values()];
    expect(box?.iterations).toBe(1_200_000);
    expect(box?.iterations).toBe(pinModule.pinIterations);

    // The number is stored with the box, so opening one written at the old
    // value does not depend on today's constant.
    const key = crypto.getRandomValues(new Uint8Array(32));
    const vaultId = seeded.vault.envelope.vaultId;
    const labels = { mode: "pin" as const, marker: "fixture-marker", torig: "fixture-torig" };
    const legacy = await pinModule.createPinBox(pin, key, vaultId, labels, {
        salt: btoa("fedcba9876543210"),
        iterations: 600_000,
    });
    expect(legacy.iterations).toBe(600_000);
    await expect(
        pinModule.openPinBox(pin, legacy, vaultId),
    ).resolves.toEqual(key);
    await expect(
        pinModule.openPinBox("1357", legacy, vaultId),
    ).rejects.toBeTruthy();
});

/* -------------------------------------------------------------------------- */
/* SEC-12                                                                     */
/* -------------------------------------------------------------------------- */

const row = (extra: Record<string, unknown> = {}) => ({
    ...entryOtp,
    id: crypto.randomUUID(),
    createdAt: 1,
    updatedAt: 2,
    ...extra,
});

test("SEC-12: an import over the entry cap is refused before anything is planned", () => {
    const incoming = Array.from({ length: MAX_IMPORT_ENTRIES + 1 }, () => row());
    expect(() => buildImportPlan(incoming, [])).toThrow(/more than 10000/);
    // Right at the cap is still accepted. Rows with the same issuer and
    // account are one identity, so the cheap distinct case is what counts here:
    // every row is planned, none is refused.
    const plan = buildImportPlan(
        Array.from({ length: MAX_IMPORT_ENTRIES }, (_, index) =>
            row({ account: `user-${index}@test.invalid` }),
        ),
        [],
    );
    expect(plan.additions.length + plan.duplicates.length + plan.conflicts.length).toBe(
        MAX_IMPORT_ENTRIES,
    );
    expect(plan.invalid).toEqual([]);
});

test("SEC-12: unknown fields on an imported entry are dropped", () => {
    const plan = buildImportPlan(
        [
            row({
                secret: "JBSWY3DPEHPK3PXP",
                __proto__: { polluted: true },
                admin: true,
                payload: "<script>",
                syncBase: undefined,
            }),
            row({ account: "second@test.invalid", evil: "kept?" }),
        ],
        [],
    );
    expect(plan.invalid).toEqual([]);
    for (const { entry } of plan.additions) {
        expect(Object.keys(entry).sort()).toEqual(
            Object.keys(entry)
                .filter((key) => key !== "admin" && key !== "payload" && key !== "evil" && key !== "polluted")
                .sort(),
        );
        expect(entry).not.toHaveProperty("admin");
        expect(entry).not.toHaveProperty("payload");
        expect(entry).not.toHaveProperty("evil");
        expect(entry).not.toHaveProperty("polluted");
        // The fields it does declare survive untouched.
        expect(entry).toMatchObject({
            issuer: entryOtp.issuer,
            digits: entryOtp.digits,
            algorithm: entryOtp.algorithm,
            createdAt: 1,
        });
    }
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
});

test("SEC-12: a legitimate `extra` bag still survives the whitelist", () => {
    const extra = { codeDisplay: { trashed: false } };
    const plan = buildImportPlan([row({ extra })], []);
    expect(plan.additions[0]?.entry.extra).toEqual(extra);
});

/* -------------------------------------------------------------------------- */
/* SEC-01 / SEC-16: the password is not retained twice                        */
/* -------------------------------------------------------------------------- */

test("SEC-01: signing in keeps one copy of the password, and signing out drops it", async () => {
    const calls = captureFetch(() => ({ username: "alone" }));
    const { loginAdmin, logoutAdmin } = await import(
        "../src/components/auth-workers/api"
    );
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    // The login body is the only place the password travels, as before.
    const answer = await loginAdmin("alone", password);
    expect(answer).toEqual({ username: "alone" });
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
        username: "alone",
        password,
    });
    expect(vault.heldVaultPassword()).toBe(password);
    expect(vault.hasPendingPassword()).toBe(true);

    await logoutAdmin();
    expect(vault.heldVaultPassword()).toBeUndefined();
    expect(vault.hasPendingPassword()).toBe(false);
    expect(calls.map(({ url }) => url)).toEqual([
        "/api/v1/auth/login",
        "/api/v1/auth/logout",
    ]);
    expect(String(calls[1]?.init?.headers ?? "")).not.toContain(password);
    expect(origin).toContain("auth.test");
});
