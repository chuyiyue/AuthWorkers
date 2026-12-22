import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EnteProvider } from "../src/services/auth-workers/vault/types";
import {
    fakeWorker,
    memoryStorage,
    newState,
    seededVault,
} from "./fixtures/vault-worker";

/**
 * Binding, the data-source screen's state, and the synthetic Worker behind it.
 *
 * The bug this pins: a browser tab can still hold an Ente provider after the
 * deployment's KV lost it (cleared or replaced). Re-binding the same account
 * then skipped the provider write because the in-memory list already named it,
 * and the following session write failed against the missing provider record.
 * The screen consequently showed an empty source list while other copies of
 * the vault still showed the codes.
 */

vi.mock("../src/services/auth-workers/sync/ente", () => ({
    createVaultEnteSync: () => ({
        syncNow: async () => ({ state: "complete" }),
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

const accountId = 42;
const providerIdFor = async (id: number) => {
    const hash = new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(`auth-workers:ente-account:${id}`),
        ),
    );
    const bytes = hash.slice(0, 16);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) =>
        byte.toString(16).padStart(2, "0"),
    ).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

beforeEach(() => {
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

test("binding re-registers a provider missing from KV but still in memory", async () => {
    const state = newState();
    const seeded = await seededVault();
    state.vault = seeded.vault as unknown as typeof state.vault;
    state.keyRecord = seeded.keyRecord;
    state.migrated = seeded.migrated;
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));

    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    const bind = await import(
        "../src/services/auth-workers/vault/bind-account"
    );
    vault.startSession();
    await vault.unlock();

    const providerId = await providerIdFor(accountId);
    const stale: EnteProvider = {
        id: providerId,
        type: "ente",
        displayName: "demo@example.com",
        mode: "mirror",
    };
    state.vault!.providers = [stale];
    await vault.unlock();
    expect(
        vault.getProviders().find(({ id }) => id === providerId),
    ).toBeDefined();

    // Simulate the deployment KV losing the provider row while this tab still
    // has it from its earlier snapshot.
    state.vault!.providers = [];
    state.sessions = new Map();
    expect(
        vault.getProviders().find(({ id }) => id === providerId),
    ).toBeDefined();

    bind.requestEnteBinding("display");
    await bind.bindVerifiedEnteAccount(
        accountId,
        "demo@example.com",
        binding.token,
        binding.masterKey,
    );

    expect(state.vault!.providers).toMatchObject([
        {
            id: providerId,
            type: "ente",
            displayName: "demo@example.com",
            mode: "mirror",
        },
    ]);
    expect(state.sessions?.has(providerId)).toBe(true);
});

test("a stale snapshot does not drop a provider already loaded in memory", async () => {
    const state = newState();
    const seeded = await seededVault();
    state.vault = seeded.vault as unknown as typeof state.vault;
    state.keyRecord = seeded.keyRecord;
    state.migrated = seeded.migrated;
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));

    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    vault.startSession();
    await vault.unlock();
    const providerId = crypto.randomUUID();
    await vault.saveEnteProvider({
        id: providerId,
        displayName: "demo@example.com",
        disconnected: false,
        mode: "display",
    });

    // A read that raced the provider write reports the old provider list.
    state.staleSnapshot = true;
    await vault.refreshEntries();
    expect(
        vault.getProviders().find(({ id }) => id === providerId),
    ).toMatchObject({ type: "ente", displayName: "demo@example.com" });

    // Once the read catches up the list is still the same one.
    state.staleSnapshot = false;
    await vault.refreshEntries();
    expect(
        vault.getProviders().find(({ id }) => id === providerId),
    ).toBeDefined();
});
