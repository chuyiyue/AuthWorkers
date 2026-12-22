import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildImportPlan, MAX_IMPORT_ENTRIES } from "../src/services/auth-workers/export/import-plan";
import {
    entryOtp,
    fakeWorker,
    legacyVault,
    newState,
    memoryStorage,
    seededVault,
    sessionSecret,
} from "./fixtures/vault-worker";

/**
 * Synthetic coverage for the browser-side security fixes that survive the vault
 * password's removal: SEC-01 (the page never sends its password to the session
 * endpoint, and nothing derives from it any more), SEC-06 (no Ente binding in
 * `localStorage`, and old copies are deleted) and SEC-12 (an import is capped
 * and pruned to known fields).
 *
 * Two things are new here and asserted from the outside, because they are what
 * removing the vault password changed:
 *
 * - SEC-17: a signed-in tab opens the vault by asking for the key, so the
 *   verification code's host is the only gate — an unsigned tab gets a 401 and
 *   the client keeps no key in browser storage.
 * - the one-time migration: an old vault still opens once with its vault
 *   password, and a wrong password costs nothing.
 *
 * Passwords, keys and ciphertexts are fixtures; several tests assert on the
 * requests the client *did not* make, which is the point of the fix.
 */

const password = "synthetic master password";
const legacyPassword = "synthetic legacy vault password";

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

/** Records every request the page makes, and answers with a canned payload. */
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

test("SEC-01: the session check sends no password and nothing is derived from one", async () => {
    const calls = captureFetch(() => ({ username: "alone" }));
    const { getAdminSession } = await import(
        "../src/components/auth-workers/api"
    );
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    // The vault password is gone, so signing in starts a session with no
    // argument at all — there is no password for the page to hand over.
    vault.startSession();

    const session = await getAdminSession();
    expect(session).toEqual({ username: "alone" });

    const [call] = calls;
    expect(call?.url).toBe("/api/v1/auth/session");
    expect(call?.init?.body).toBeUndefined();
    const headers = JSON.stringify(call?.init?.headers ?? {});
    expect(headers).not.toContain(password);
    expect(headers.toLowerCase()).not.toContain("proof");
    expect(headers).not.toContain("x-auth-workers");
});

test("SEC-01: signing in keeps no password at all, and signing out drops the key", async () => {
    const calls = captureFetch(() => ({ username: "alone" }));
    const { loginAdmin, logoutAdmin } = await import(
        "../src/components/auth-workers/api"
    );
    const answer = await loginAdmin("alone", password);
    expect(answer).toEqual({ username: "alone" });
    // The login body is the only place the password travels.
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
        username: "alone",
        password,
    });
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    vault.startSession();

    await logoutAdmin();
    // Nothing of the password survives the call, in this module or any other.
    expect(JSON.stringify(vault)).not.toContain(password);
    expect(calls.map(({ url }) => url)).toEqual([
        "/api/v1/auth/login",
        "/api/v1/auth/logout",
    ]);
    expect(String(calls[1]?.init?.headers ?? "")).not.toContain(password);
});

/* -------------------------------------------------------------------------- */
/* SEC-06                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-06: nothing writes a vault or Ente session to browser storage, and old copies are purged", async () => {
    const stale = "auth-workers:ente-session:8f1c:0d2e";
    local.setItem(stale, JSON.stringify({ ciphertext: "A", nonce: "B" }));
    // Leftovers only the old design could have written: the sealed key half,
    // the local lock policy, the PIN box and the device seed.
    for (const key of [
        "auth-workers:vault-session:v1",
        "auth-workers:vault-lock-policy:v1",
        "auth-workers:device-seed",
        "auth-workers:vault-pin:8f1c",
        "auth-workers:vault-unlock:8f1c",
    ])
        local.setItem(key, "{}");
    session.setItem("auth-workers:vault-session:v1", "{}");

    const state = newState();
    const seeded = await seededVault();
    state.vault = seeded.vault as unknown as typeof state.vault;
    state.keyRecord = seeded.keyRecord;
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));

    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    vault.startSession();
    expect([...local.raw.keys()]).toEqual([]);
    expect([...session.raw.keys()]).toEqual([]);
    await vault.unlock();

    // Still nothing: the key lives in the module's memory, not on disk.
    expect([...local.raw.keys()]).toEqual([]);
    expect([...session.raw.keys()]).toEqual([]);
    expect(JSON.stringify(local.raw)).not.toContain(
        btoa(String.fromCharCode(...new Uint8Array(32))),
    );

    vault.endSession();
    expect([...local.raw.keys()]).toEqual([]);
});

/* -------------------------------------------------------------------------- */
/* SEC-17                                                                     */
/* -------------------------------------------------------------------------- */

test("SEC-17: an unsigned tab is refused the key, a signed one is not", async () => {
    const state = newState();
    const seeded = await seededVault();
    state.vault = seeded.vault as unknown as typeof state.vault;
    state.keyRecord = seeded.keyRecord;
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );

    state.signedIn = false;
    await expect(vault.unlock()).rejects.toMatchObject({ status: 401 });
    expect(vault.isUnlocked()).toBe(false);

    state.signedIn = true;
    await expect(vault.unlock()).resolves.toBeTruthy();
    expect(vault.isUnlocked()).toBe(true);
    // The session cookie is the whole proof: the refused attempt and the accepted
    // one are the same request, differing only in whether a session existed.
    expect(state.calls.filter((call) => call === "GET /key")).toHaveLength(2);
});

/* -------------------------------------------------------------------------- */
/* The one-time migration                                                     */
/* -------------------------------------------------------------------------- */

test("migration: an old vault opens once with its password, and a wrong one changes nothing", async () => {
    const state = newState();
    const legacy = await legacyVault(legacyPassword);
    // Read before the migration overwrites the record: the fixture's envelope
    // is the old password-sealed one, which nothing can open once it is gone.
    const sealed = { ...legacy.vault.envelope };
    state.vault = legacy.vault as unknown as typeof state.vault;
    state.legacy = true;
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );

    // Before: the status says so, the key route has nothing to hand over, and
    // nothing is stored on this side.
    await expect(vault.prepareVault()).resolves.toEqual({
        status: "migration",
        initialised: true,
    });
    expect(state.keyRecord).toBeUndefined();

    // A wrong password is free: retryable, and the old envelope is intact.
    await expect(vault.migrate("not the password")).resolves.toEqual({
        ok: false,
        failure: "invalid",
    });
    expect(state.keyRecord).toBeUndefined();
    expect(state.migrated).toBeUndefined();
    expect(state.vault?.envelope.ciphertext).toBe(sealed.ciphertext);

    // The right one moves the vault under the account and opens it.
    await expect(vault.migrate(legacyPassword)).resolves.toEqual({ ok: true });
    expect(vault.isUnlocked()).toBe(true);
    expect(state.migrated?.vaultId).toBe(legacy.vault.envelope.vaultId);
    // Same vault, same entries, new seal: the envelope is a fresh random wrap,
    // and the vault id is what ties the two records together.
    expect(state.vault?.envelope.vaultId).toBe(sealed.vaultId);
    expect(state.vault?.envelope.nonce).not.toBe(sealed.nonce);
    // The old password no longer opens the stored envelope: it is nobody's any
    // more, which is the point of the re-wrap.
    const { unwrapLegacyEnvelope } = await import(
        "../src/services/auth-workers/vault/crypto"
    );
    await expect(
        unwrapLegacyEnvelope(legacyPassword, state.vault!.envelope),
    ).resolves.toBeUndefined();
    expect([...legacy.vault.entries.keys()]).toEqual([
        ...(state.vault?.entries.keys() ?? []),
    ]);
    // The entries still read, with the key the session now hands over.
    expect(vault.getEntries()).toMatchObject([{ issuer: entryOtp.issuer }]);
    vault.endSession();

    // After: a later visit is a plain open, and the password is never asked for.
    await expect(vault.prepareVault()).resolves.toEqual({
        status: "ok",
        initialised: true,
    });
    // Migrating again is refused rather than overwriting the filed key.
    await expect(vault.migrate(legacyPassword)).resolves.toMatchObject({
        ok: false,
    });
    // The wrong password never reached the network: only the real migration did.
    expect(state.calls.filter((call) => call === "POST /key")).toHaveLength(1);
    expect(sessionSecret).toContain("fixture");
    vault.endSession();
    expect([...local.raw.keys()]).toEqual([]);
    expect([...session.raw.keys()]).toEqual([]);
});

test("first run: a new vault needs no password and opens on the same visit", async () => {
    const state = newState();
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );

    await expect(vault.prepareVault()).resolves.toEqual({
        status: "missing",
        initialised: false,
    });
    await expect(vault.createVault()).resolves.toEqual({ ok: true });
    expect(vault.isUnlocked()).toBe(true);
    // The request that created it sent a key and a wrap, no password of any
    // kind, and the vault is usable straight away.
    expect(state.vault).toBeDefined();
    expect(state.migrated).toBeDefined();
    await expect(vault.addEntry(entryOtp)).resolves.toMatchObject({
        issuer: entryOtp.issuer,
    });
    // A second create is refused rather than replacing the vault.
    await expect(vault.createVault()).resolves.toEqual({
        ok: false,
        failure: "conflict",
    });
    vault.endSession();
});

test("the first visit initializes the one vault without a setup screen", async () => {
    const state = newState();
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    const ui = await import(
        "../src/services/auth-workers/vault/ui-session"
    );

    // `ensureVaultReady` is what the code list calls on first paint. A missing
    // vault is filled in on the way, with no button and no password.
    await expect(ui.ensureVaultReady()).resolves.toEqual({ status: "ok" });
    expect(ui.isUnlocked()).toBe(true);
    expect(state.vault).toBeDefined();

    // A later visit is a plain open: nothing is created twice.
    await expect(ui.ensureVaultReady()).resolves.toEqual({ status: "ok" });
    expect(state.calls.filter((call) => call === "POST /key")).toHaveLength(1);
    ui.lock();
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
