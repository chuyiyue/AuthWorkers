import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EnteProvider } from "../src/services/auth-workers/vault/types";
import {
    fakeWorker,
    memoryStorage,
    newState,
    seededVault,
} from "./fixtures/vault-worker";

/**
 * Opening the vault must not sync.
 *
 * Roye 2026-12-22 19:14: 验证码同步改手动同步，不要每次打开都刷新. The tests
 * below pin that rule where the screens actually use it:
 *
 * - `unlock()` — every open, refresh, route change and second tab — reads the
 *   stored session and never reaches Ente, and writes no history row;
 * - the sync button's path (`syncEnteSource`) pulls, then mirrors, once;
 * - a display-only source is pulled and not mirrored, without throwing;
 * - a pull that cannot run rejects and mirrors nothing;
 * - a binding still pulls once, recorded as `bind`;
 * - flipping the session switch does not pull.
 *
 * Ente is a stand-in: `createVaultEnteSync` counts each `syncNow(trigger)`, so
 * "did this path pull" is an array rather than an inference.
 */

const pulls: [string, string][] = [];

vi.mock("../src/services/auth-workers/sync/ente", () => ({
    createVaultEnteSync: (
        _binding: unknown,
        _signal: unknown,
        sourceId: string,
    ) => ({
        syncNow: async (trigger: string) => {
            pulls.push([sourceId, trigger]);
            // What a real pull leaves behind: the source's rows, handed to the
            // mirror through the same door the engine uses.
            const { replaceLiveEntries } =
                await import("../src/services/auth-workers/vault/vault-session");
            replaceLiveEntries(sourceId, [
                {
                    id: `${sourceId}-row-1`,
                    issuer: "Synthetic",
                    account: "pulled@test.invalid",
                    secret: "JBSWY3DPEHPK3PXP",
                    type: "totp",
                    digits: 6,
                    period: 30,
                    algorithm: "SHA1",
                    sourceId,
                    origin: "ente",
                    syncWithEnte: true,
                    syncState: "synced",
                    syncTargetSourceIds: [],
                    createdAt: 1,
                    updatedAt: 2,
                    trashedAt: null,
                },
            ]);
            return { state: "complete", lastSyncAt: 1_800_000_000_000 };
        },
    }),
}));
vi.mock("ente-base/http", () => ({ isHTTP401Error: () => false }));
vi.mock("ente-accounts/services/accounts-db", () => ({
    updateSavedLocalUser: vi.fn(),
}));
vi.mock("ente-base/token", () => ({
    removeAuthToken: vi.fn(async () => undefined),
}));

const binding = { token: "synthetic-token", masterKey: "A".repeat(43) + "=" };
const sourceId = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e11";

/** One vault that opens, with one Ente source and room for its session. */
async function openableVault(mode: "display" | "mirror") {
    const state = newState();
    const seeded = await seededVault();
    state.vault = seeded.vault as unknown as typeof state.vault;
    state.keyRecord = seeded.keyRecord;
    state.migrated = seeded.migrated;
    // The fixture's vault is seeded above, so it is there.
    state.vault!.providers = [
        {
            id: sourceId,
            type: "ente",
            displayName: "demo@test.invalid",
            mode,
        } satisfies EnteProvider,
    ];
    state.partitionIndexes?.add(sourceId);
    state.sessions = new Map();
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    return state;
}

const imports = async () => ({
    vault: await import("../src/services/auth-workers/vault/vault-session"),
    ui: await import("../src/services/auth-workers/vault/ui-session"),
});

const mirrored = (entries: { mirroredFromSourceId?: string }[]) =>
    entries.some((entry) => entry.mirroredFromSourceId === sourceId);

beforeEach(() => {
    pulls.length = 0;
    vi.stubGlobal("window", {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { visibilityState: "visible" });
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

test("opening the vault reads the session and never reaches Ente", async () => {
    const state = await openableVault("display");
    const { vault } = await imports();
    vault.startSession();
    // The session is written while the vault is open, then the open is repeated:
    // that second open is the one this test is about.
    await vault.unlock();
    await vault.saveEnteSession(sourceId, binding);
    vault.startSession();
    state.calls.length = 0;

    await vault.unlock();
    expect(vault.isUnlocked()).toBe(true);

    // The session record is still read — that is how the row knows the source's
    // state — and the restore finishes without a pull. It resolves after
    // `unlock()`, so the assertions wait for it.
    await expect(vault.waitForEnteRestoration()).resolves.toMatchObject({
        [sourceId]: { status: "restored" },
    });
    expect(state.calls).toContain(`GET /sources/${sourceId}/session`);
    expect(pulls).toEqual([]);

    // A refresh, a route change and a second tab are the same call again.
    for (let i = 0; i < 2; i++) {
        vault.startSession();
        await vault.unlock();
        await vault.waitForEnteRestoration();
    }
    expect(pulls).toEqual([]);
});

test("opening the vault writes no sync history, not even for an expired session", async () => {
    const state = await openableVault("display");
    const { vault } = await imports();
    vault.startSession();
    await vault.unlock();
    // An expired binding is the case that used to record a row on every open.
    await vault.saveEnteSession(sourceId, { ...binding, expiresAt: 1 });
    vault.startSession();
    state.calls.length = 0;

    await vault.unlock();
    await vault.waitForEnteRestoration();
    expect(pulls).toEqual([]);
    // Recording history reads and writes `vault:sync-history`; the open does
    // neither.
    expect(state.calls.filter((call) => call.includes("sync-history"))).toEqual(
        [],
    );
});

test("the sync button pulls once and mirrors into the vault", async () => {
    const state = await openableVault("mirror");
    const { vault, ui } = await imports();
    vault.startSession();
    await vault.unlock();
    await vault.saveEnteSession(sourceId, binding);
    // Reopened so the open under test sees a stored session.
    vault.startSession();
    await vault.unlock();
    state.calls.length = 0;

    await ui.syncEnteSource(sourceId, "manual");

    expect(pulls).toEqual([[sourceId, "manual"]]);
    expect(mirrored(vault.getEntries())).toBe(true);
});

test("a display-only source is pulled and not mirrored, without throwing", async () => {
    const state = await openableVault("display");
    const { vault, ui } = await imports();
    vault.startSession();
    await vault.unlock();
    await vault.saveEnteSession(sourceId, binding);
    // Reopened so the open under test sees a stored session.
    vault.startSession();
    await vault.unlock();
    state.calls.length = 0;

    await expect(ui.syncEnteSource(sourceId, "manual")).resolves.toBeUndefined();
    expect(pulls).toEqual([[sourceId, "manual"]]);
    expect(mirrored(vault.getEntries())).toBe(false);
});

test("a pull that cannot run rejects and mirrors nothing", async () => {
    await openableVault("mirror");
    const { vault, ui } = await imports();
    vault.startSession();
    await vault.unlock();
    await vault.saveEnteSession(sourceId, { ...binding, expiresAt: 1 });
    vault.startSession();
    await vault.unlock();

    await expect(ui.syncEnteSource(sourceId, "manual")).rejects.toMatchObject({
        name: "EnteSyncError",
        restoration: { status: "expired" },
    });
    expect(pulls).toEqual([]);
    expect(mirrored(vault.getEntries())).toBe(false);
});

test("binding still pulls once, and the record says bind", async () => {
    const state = newState();
    const seeded = await seededVault();
    seeded.vault.entries.clear();
    state.vault = seeded.vault as unknown as typeof state.vault;
    state.keyRecord = seeded.keyRecord;
    state.migrated = seeded.migrated;
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));

    const { vault } = await imports();
    const bind =
        await import("../src/services/auth-workers/vault/bind-account");
    vault.startSession();
    await bind.bindVerifiedEnteAccount(
        42,
        "demo@test.invalid",
        binding.token,
        binding.masterKey,
    );
    // The pull is fire-and-forget on purpose: the binding must not wait on
    // Ente, so the test waits for it instead.
    await vi.waitFor(() => expect(pulls).toHaveLength(1));
    expect(pulls[0]?.[1]).toBe("bind");
});

test("switching the session off and on again pulls nothing", async () => {
    await openableVault("mirror");
    const { vault } = await imports();
    vault.startSession();
    await vault.unlock();
    await vault.saveEnteSession(sourceId, binding);

    await vault.setEnteSessionSyncEnabled(sourceId, false);
    await vault.setEnteSessionSyncEnabled(sourceId, true);
    expect(pulls).toEqual([]);
});
