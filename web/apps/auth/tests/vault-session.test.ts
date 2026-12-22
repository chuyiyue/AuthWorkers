import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
    createVaultEnvelope,
    encryptEntry,
    newVaultKey,
} from "../src/services/auth-workers/vault/crypto";
import type {
    EncryptedEntry,
    VaultOtp,
} from "../src/services/auth-workers/vault/types";
import {
    addEntry,
    confirmEnteTargetChange,
    dryRunDataHealth,
    getEntries,
    getSyncEntries,
    getTrashedEntries,
    getVaultBackup,
    isUnlocked,
    lock,
    purgeEntry,
    restoreEntry,
    setSyncTargets,
    trashEntry,
    unlock,
    updateMetadata,
    waitForEnteRestoration,
} from "../src/services/auth-workers/vault/vault-session";

/**
 * The session is the unlock.
 *
 * There is no vault password and no PIN any more, so `unlock()` sends nothing
 * but the cookie and reads the key the Worker hands over. A refresh, a second
 * tab and another device all take the same path, which is what these tests
 * exercise: nothing here is stored in the browser, and nothing is derived from
 * anything the user types.
 */

const otp: VaultOtp = {
    issuer: "Synthetic",
    account: "fixture@test.invalid",
    secret: "my",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
};

beforeEach(() => {
    vi.stubGlobal("window", {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { visibilityState: "visible" });
});

afterEach(() => {
    lock();
    vi.unstubAllGlobals();
});

test("opens on the handed-over key, keeps requests opaque and reopens without a prompt", async () => {
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    const handed = btoa(String.fromCharCode(...key));
    key.fill(0);
    let encrypted: EncryptedEntry | undefined;
    const respond = (data: unknown) =>
        Promise.resolve(Response.json({ success: true, data }));
    const fetch = vi.fn<typeof globalThis.fetch>((url, init) => {
        if (url === "api/v1/vault/key" && (init?.method ?? "GET") === "GET")
            // A fresh object per call: `unlock` blanks the one it is given.
            return respond({ vaultId: envelope.vaultId, key: handed });
        if (url === "api/v1/vault" && init?.method === "GET") {
            const entries = encrypted
                ? [{ id: encrypted.id, revision: 1, updatedAt: 1 }]
                : [];
            return respond({
                envelope,
                index: { vaultRevision: entries.length, entries },
                vaultRevision: entries.length,
            });
        }
        if (url === "api/v1/vault/entries") {
            const raw = init?.body;
            if (typeof raw !== "string") throw new Error("Expected JSON body");
            // Nothing the user typed or the answer carried is on the wire.
            expect(raw).not.toContain(otp.issuer);
            expect(raw).not.toContain(otp.account);
            expect(raw).not.toContain(handed);
            const { id, ciphertext, nonce } = JSON.parse(raw) as EncryptedEntry;
            encrypted = { id, ciphertext, nonce, revision: 1, updatedAt: 1 };
            return respond({
                entry: { id, revision: 1, updatedAt: 1 },
                vaultRevision: 1,
            });
        }
        if (url === "api/v1/vault/entries/batch")
            return respond({
                entries: encrypted ? [encrypted] : [],
                missing: [],
            });
        if (
            typeof url === "string" &&
            url.startsWith("api/v1/vault/entries/") &&
            encrypted
        ) {
            if (typeof init?.body !== "string")
                throw new Error("Expected JSON body");
            const { baseRevision, ...box } = JSON.parse(init.body) as Pick<
                EncryptedEntry,
                "nonce" | "ciphertext"
            > & { baseRevision: number };
            expect(baseRevision).toEqual(encrypted.revision);
            if (init.method === "PUT") {
                encrypted = {
                    ...encrypted,
                    ...box,
                    revision: baseRevision + 1,
                };
                return respond({
                    entry: encrypted,
                    vaultRevision: encrypted.revision,
                });
            }
            if (init.method === "DELETE") {
                encrypted = undefined;
                return respond({ vaultRevision: baseRevision + 1 });
            }
        }
        throw new Error(`Unexpected vault request ${url}`);
    });
    vi.stubGlobal("fetch", fetch);

    await unlock();
    expect(isUnlocked()).toBe(true);

    const entry = await addEntry(otp);
    expect(entry.secret).toBe("MY======");

    // Locking drops the key; opening again asks the Worker and needs no prompt.
    lock();
    expect(isUnlocked()).toBe(false);
    expect(getEntries()).toEqual([]);
    await unlock();
    expect(isUnlocked()).toBe(true);
    expect(getEntries()).toEqual([entry]);

    await expect(purgeEntry(entry.id)).rejects.toThrow("Trash the entry first");
    await trashEntry(entry.id);
    expect(getEntries()).toEqual([]);
    expect(getTrashedEntries()[0]?.id).toBe(entry.id);
    expect(typeof getTrashedEntries()[0]?.trashedAt).toBe("number");
    await restoreEntry(entry.id);
    expect(getEntries()).toMatchObject([{ id: entry.id, trashedAt: null }]);
    await trashEntry(entry.id);
    await purgeEntry(entry.id);
    expect(getTrashedEntries()).toEqual([]);
    expect(encrypted).toBeUndefined();
    // One key read per open, and nothing else was ever asked for.
    expect(
        fetch.mock.calls.filter(([url]) => url === "api/v1/vault/key"),
    ).toHaveLength(2);
});

test("refuses a handover whose key is not 32 bytes", async () => {
    const envelope = await createVaultEnvelope(newVaultKey());
    vi.stubGlobal(
        "fetch",
        vi.fn<typeof globalThis.fetch>((url) =>
            Promise.resolve(
                Response.json({
                    success: true,
                    data:
                        url === "api/v1/vault/key"
                            ? { vaultId: envelope.vaultId, key: btoa("short") }
                            : { envelope, index: { entries: [] } },
                }),
            ),
        ),
    );
    await expect(unlock()).rejects.toThrow("damaged");
    expect(isUnlocked()).toBe(false);
});

test("edits vault metadata with the administrator session while locked", async () => {
    const patch = { displayName: "Synthetic vault" };
    const saved = { ...patch, note: "Existing note" };
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
        Promise.resolve(Response.json({ success: true, data: saved })),
    );
    vi.stubGlobal("fetch", fetch);

    expect(isUnlocked()).toBe(false);
    await expect(updateMetadata(patch)).resolves.toEqual(saved);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("api/v1/vault/meta", {
        method: "PATCH",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
    });
});

test("loads source partitions and preserves source when changing the sync target", async () => {
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    const keyFor = btoa(String.fromCharCode(...key));
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    const id = crypto.randomUUID();
    const encrypted = await encryptEntry(
        {
            ...otp,
            secret: "MY======",
            id,
            sourceId: first,
            syncTargetSourceId: first,
            syncWithEnte: true,
            syncState: "synced",
            origin: "ente",
            enteEntityId: "remote",
            createdAt: 1,
            updatedAt: 1,
            trashedAt: 1,
        },
        envelope.vaultId,
        1,
        key,
    );
    key.fill(0);
    const record = { id, revision: 1, updatedAt: 1, ...encrypted };
    const respond = (data: unknown) =>
        Promise.resolve(Response.json({ success: true, data }));
    const providers = [
        { id: first, type: "ente", displayName: "First" },
        { id: second, type: "ente", displayName: "Second" },
    ];
    vi.stubGlobal(
        "fetch",
        vi.fn<typeof globalThis.fetch>((url, init) => {
            if (url === "api/v1/vault/key")
                return respond({ vaultId: envelope.vaultId, key: keyFor });
            if (url === `api/v1/vault/entries/batch?sourceId=${first}`)
                return respond({ entries: [record], missing: [] });
            if (
                url === `api/v1/vault/entries/${id}?sourceId=${first}` &&
                init?.method === "PUT"
            ) {
                record.revision++;
                return respond({
                    entry: record,
                    vaultRevision: record.revision,
                });
            }
            if (
                typeof url === "string" &&
                [
                    `api/v1/vault?sourceId=${first}`,
                    `api/v1/vault?sourceId=${second}`,
                    "api/v1/vault",
                ].includes(url)
            )
                return respond({
                    envelope,
                    providers,
                    index: {
                        entries:
                            url === `api/v1/vault?sourceId=${first}`
                                ? [record]
                                : [],
                    },
                });
            throw new Error(`Unexpected vault request ${url}`);
        }),
    );
    await unlock();
    expect(getEntries(first)).toEqual([]);
    expect(getTrashedEntries(second)).toEqual([]);
    expect(getTrashedEntries(first)).toMatchObject([{ id, sourceId: first }]);
    await setSyncTargets(id, [second]);
    await confirmEnteTargetChange(id, first, "keep");
    const backup = getVaultBackup();
    expect(backup.sources).toContainEqual({ id: first, displayName: "First" });
    expect(backup).toMatchObject({
        entries: [
            {
                id,
                sourceId: first,
                syncTargetSourceId: second,
                retiredEnteLinks: [
                    { sourceId: first, entityId: "remote", choice: "keep" },
                ],
            },
        ],
    });
});

test("a display-only source shows its codes without ever counting as KV rows", async () => {
    // Roye 19:21 rule 2: display means show only. The codes reach the screen
    // through `replaceLiveEntries`, which is memory, and the export/KV backup
    // must not count them.
    const { replaceLiveEntries } =
        await import("../src/services/auth-workers/vault/vault-session");
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    const handed = btoa(String.fromCharCode(...key));
    const { encryptEnteBinding } =
        await import("../src/services/auth-workers/vault/ente-session-storage");
    const sourceId = crypto.randomUUID();
    const box = await encryptEnteBinding(
        { token: "fixture-token", masterKey: handed },
        envelope.vaultId,
        sourceId,
        key,
    );
    let bound = false;
    key.fill(0);
    const respond = (data: unknown) =>
        Promise.resolve(Response.json({ success: true, data }));
    const fetch = vi.fn<typeof globalThis.fetch>((url, init) => {
        if (url === "api/v1/vault/key")
            return respond({ vaultId: envelope.vaultId, key: handed });
        if (url === "api/v1/vault")
            return respond({
                providers: [
                    {
                        id: sourceId,
                        type: "ente",
                        displayName: "Display",
                        mode: "display",
                    },
                ],
                envelope,
                index: { vaultRevision: 0, entries: [] },
                vaultRevision: 0,
            });
        if (url === `api/v1/vault?sourceId=${sourceId}`)
            return respond({
                envelope,
                index: { vaultRevision: 0, entries: [] },
                vaultRevision: 0,
            });
        if (url === `api/v1/vault/sources/${sourceId}/session`)
            return respond({ enabled: bound, box: bound ? box : null });
        if (url instanceof URL && url.origin === "https://api.ente.com")
            return Promise.resolve(new Response(null, { status: 401 }));
        throw new Error(`Unexpected vault request ${url} with ${init?.method}`);
    });
    vi.stubGlobal("fetch", fetch);
    await unlock();

    expect(getEntries(sourceId)).toEqual([]);
    replaceLiveEntries(sourceId, [
        {
            ...otp,
            secret: "MY======",
            id: "live-1",
            sourceId,
            origin: "ente",
            displayOnly: true,
            syncWithEnte: false,
            syncState: "local-only",
            createdAt: 1,
            updatedAt: 1,
        },
    ]);
    expect(getEntries(sourceId)).toMatchObject([
        { id: "live-1", displayOnly: true },
    ]);
    // Memory only: nothing was written, and the KV backup does not count it.
    expect(
        fetch.mock.calls.filter(
            ([, init]) => (init?.method ?? "GET") !== "GET",
        ),
    ).toEqual([]);
    expect(getSyncEntries()).toEqual([]);
    expect(getVaultBackup().entries).toEqual([]);

    await waitForEnteRestoration();
    fetch.mockClear();
    bound = true;
    const health = await dryRunDataHealth();
    expect(health.kv.total).toBe(0);
    expect(health.ente).toEqual([
        { name: "Display", sourceId, status: "error" },
    ]);
    expect(
        fetch.mock.calls.map(([url, init]) => [
            url instanceof URL ? url.origin : url,
            init?.method ?? "GET",
        ]),
    ).toEqual([
        [`api/v1/vault/sources/${sourceId}/session`, "GET"],
        ["https://api.ente.com", "GET"],
    ]);
});
