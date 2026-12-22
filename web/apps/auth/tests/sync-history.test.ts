import { expect, test, vi } from "vitest";
import {
    MAX_SYNC_HISTORY_ITEMS,
    appendSyncHistory,
    createSyncHistoryRecorder,
    decryptSyncHistory,
    encryptSyncHistory,
    normalizeSyncHistory,
    readSyncHistory,
    syncFailureCopy,
    syncHistoryFromMirror,
    syncHistoryFromRestoration,
    syncHistoryFromResult,
    syncTriggerKey,
    type SyncHistoryEntry,
} from "../src/services/auth-workers/sync/history";
import type { CipherBox } from "../src/services/auth-workers/vault/types";

const vaultId = crypto.randomUUID();
const key = new Uint8Array(32).fill(7);
const otherKey = new Uint8Array(32).fill(9);

const sample = (
    id: string,
    at: number,
    patch: Partial<SyncHistoryEntry> = {},
): SyncHistoryEntry => ({
    id,
    at,
    sourceId: "source-a",
    sourceName: "demo@example.com",
    sourceType: "ente",
    trigger: "manual",
    ok: true,
    counts: { pulled: 5, added: 1, updated: 2, removed: 0, failed: 0 },
    ...patch,
});

test("encrypts and decrypts sync history with vault AAD", async () => {
    const entries = [
        sample("b", 2000),
        sample("a", 1000, { ok: false, failure: { kind: "http", status: 401 } }),
    ];
    const box = await encryptSyncHistory(entries, vaultId, key);
    expect(JSON.stringify(box)).not.toContain("demo@example.com");
    await expect(decryptSyncHistory(box, vaultId, key)).resolves.toEqual(
        entries,
    );
    await expect(
        decryptSyncHistory(box, crypto.randomUUID(), key),
    ).rejects.toThrow();
    await expect(decryptSyncHistory(box, vaultId, otherKey)).rejects.toThrow();
});

test("sorts newest first, deduplicates by id, and caps at 50 items", () => {
    let list: SyncHistoryEntry[] = [];
    for (let i = 1; i <= 55; i++) {
        list = appendSyncHistory(list, sample(`id-${i}`, i * 1000));
    }
    expect(list).toHaveLength(MAX_SYNC_HISTORY_ITEMS);
    expect(list[0]?.id).toBe("id-55");
    expect(list[49]?.id).toBe("id-6");

    // Replacing an existing id updates it without creating a duplicate.
    const deduped = appendSyncHistory(
        list,
        sample("id-55", 55_000, { ok: false, failure: { kind: "network" } }),
    );
    expect(deduped).toHaveLength(50);
    expect(deduped[0]?.ok).toBe(false);
    expect(deduped[0]?.failure).toEqual({ kind: "network" });
});

test("drops malformed records during normalization", () => {
    const clean = normalizeSyncHistory([
        sample("ok", 1000),
        null,
        { id: "missing-fields" },
        { ...sample("bad-trigger", 2000), trigger: "cron" },
        { ...sample("bad-source", 3000), sourceType: "dropbox" },
        {
            ...sample("bad-http", 4000),
            ok: false,
            failure: { kind: "http", status: 999 },
        },
    ]);
    expect(clean.map((item) => item.id)).toEqual(["bad-http", "ok"]);
    expect(clean[0]?.failure).toEqual({ kind: "response" });
});

test("maps sync engine, mirror, and restoration results accurately", () => {
    // `open` still appears here on purpose. A manual-only vault stops producing
    // page-open runs, but the records it already wrote stay in the history and
    // must render like any other, so the mapping keeps accepting the trigger.
    const engineOk = syncHistoryFromResult({
        sourceId: "src-1",
        sourceName: "Ente Main",
        trigger: "open",
        result: {
            state: "complete",
            lastSyncAt: 1234,
            pending: 0,
            conflicts: 0,
            processed: 3,
            total: 3,
            counts: { added: 1, updated: 2, deleted: 1, trashed: 2 },
            pullCounts: { pulled: 6, shown: 4, trash: 1, failed: 1, removed: 0 },
            log: [],
            conflictItems: [],
            detachConfirmations: [],
            targetChangeConfirmations: [],
        },
    });
    expect(engineOk).toMatchObject({
        at: 1234,
        trigger: "open",
        ok: true,
        counts: { pulled: 6, added: 1, updated: 2, removed: 3, failed: 1 },
    });
    expect(engineOk.failure).toBeUndefined();

    const engineFail = syncHistoryFromResult({
        sourceId: "src-1",
        sourceName: "Ente Main",
        trigger: "manual",
        at: 5000,
        result: {
            state: "error",
            pending: 0,
            conflicts: 0,
            processed: 0,
            total: 0,
            counts: { added: 0, updated: 0, deleted: 0, trashed: 0 },
            failure: { kind: "http", status: 401 },
            log: [],
            conflictItems: [],
            detachConfirmations: [],
            targetChangeConfirmations: [],
        },
    });
    expect(engineFail).toMatchObject({
        ok: false,
        failure: { kind: "http", status: 401 },
    });

    const mirror = syncHistoryFromMirror({
        sourceId: "src-1",
        sourceName: "Ente Main",
        counts: { total: 8, added: 2, updated: 1, trashed: 1 },
        at: 6000,
    });
    expect(mirror).toMatchObject({
        ok: true,
        trigger: "manual",
        counts: { pulled: 8, added: 2, updated: 1, removed: 1, failed: 0 },
    });

    expect(
        syncHistoryFromRestoration({
            sourceId: "src-1",
            sourceName: "Ente Main",
            trigger: "open",
            status: "expired",
            at: 7000,
        }).failure,
    ).toEqual({ kind: "expired" });
    expect(
        syncHistoryFromRestoration({
            sourceId: "src-1",
            sourceName: "Ente Main",
            trigger: "open",
            status: "revoked",
            at: 7000,
        }).failure,
    ).toEqual({ kind: "revoked" });
    expect(
        syncHistoryFromRestoration({
            sourceId: "src-1",
            sourceName: "Ente Main",
            trigger: "open",
            status: "error",
            failure: "decrypt",
            at: 7000,
        }).failure,
    ).toEqual({ kind: "decrypt" });
});

test("maps failure kinds to expected translation keys", () => {
    expect(syncFailureCopy({ kind: "http", status: 401 })).toEqual({
        key: "aw_sync_failure_rebind",
    });
    expect(syncFailureCopy({ kind: "http", status: 503 })).toEqual({
        key: "aw_vault_sync_http",
        params: { status: 503 },
    });
    expect(syncFailureCopy({ kind: "revoked" }).key).toBe(
        "aw_sync_failure_revoked",
    );
    expect(syncFailureCopy({ kind: "expired" }).key).toBe(
        "aw_sync_failure_expired",
    );
    expect(syncFailureCopy({ kind: "network" }).key).toBe(
        "aw_vault_sync_network",
    );
    expect(syncFailureCopy({ kind: "decrypt" }).key).toBe(
        "aw_vault_sync_decrypt",
    );
    expect(syncFailureCopy({ kind: "response" }).key).toBe(
        "aw_vault_sync_response",
    );
    expect(syncFailureCopy({ kind: "cursor" }).key).toBe(
        "aw_sync_failure_cursor",
    );
    expect(syncFailureCopy({ kind: "vault" }).key).toBe(
        "aw_vault_sync_vault_error",
    );
});

test("serializes concurrent appends with one PUT per sync", async () => {
    let stored: CipherBox | null = null;
    let revision = 0;
    let puts = 0;
    const recorder = createSyncHistoryRecorder({
        vaultId,
        key,
        get: async () => ({ box: stored, revision }),
        put: async (box, baseRevision) => {
            if (baseRevision !== revision) throw { code: "CONFLICT" };
            puts++;
            stored = box;
            revision++;
            return { revision };
        },
        isConflict: (err) =>
            typeof err === "object" &&
            err !== null &&
            (err as { code?: string }).code === "CONFLICT",
    });

    await Promise.all([
        recorder.record(sample("one", 1000, { sourceId: "src-1" })),
        recorder.record(sample("two", 2000, { sourceId: "src-2" })),
        recorder.record(sample("three", 3000, { sourceId: "src-3" })),
    ]);

    expect(puts).toBe(3);
    expect(revision).toBe(3);
    const { entries } = await readSyncHistory(
        async () => ({ box: stored, revision }),
        vaultId,
        key,
    );
    expect(entries.map((e) => e.id)).toEqual(["three", "two", "one"]);
});

test("retries once on revision conflict and swallows persistent errors", async () => {
    let stored: CipherBox | null = await encryptSyncHistory(
        [sample("remote", 5000)],
        vaultId,
        key,
    );
    let revision = 1;
    let firstPut = true;
    const onError = vi.fn();

    const recorder = createSyncHistoryRecorder({
        vaultId,
        key,
        get: async () => {
            if (firstPut) return { box: null, revision: 0 };
            return { box: stored, revision };
        },
        put: async (box, baseRevision) => {
            if (firstPut) {
                firstPut = false;
                throw { code: "SYNC_HISTORY_CONFLICT" };
            }
            if (baseRevision !== revision)
                throw { code: "SYNC_HISTORY_CONFLICT" };
            stored = box;
            revision++;
            return { revision };
        },
        isConflict: (err) =>
            typeof err === "object" &&
            err !== null &&
            (err as { code?: string }).code === "SYNC_HISTORY_CONFLICT",
        onError,
    });

    await recorder.record(sample("local", 6000));
    expect(onError).not.toHaveBeenCalled();
    const { entries } = await readSyncHistory(
        async () => ({ box: stored, revision }),
        vaultId,
        key,
    );
    expect(entries.map((e) => e.id)).toEqual(["local", "remote"]);

    // Persistent failure must be swallowed and passed to onError, never thrown.
    const failing = createSyncHistoryRecorder({
        vaultId,
        key,
        get: async () => {
            throw new Error("KV down");
        },
        put: async () => ({ revision: 1 }),
        isConflict: () => false,
        onError,
    });
    await expect(failing.record(sample("lost", 7000))).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
});

test("old page-open records still parse and label, but new runs never say open", () => {
    // Reading history written before the manual-only change.
    const [legacy] = normalizeSyncHistory([
        { ...sample("legacy", 1000), trigger: "open" },
    ]);
    expect(legacy).toMatchObject({ id: "legacy", trigger: "open" });
    expect(syncTriggerKey("open")).toBe("aw_sync_trigger_open");

    // The three triggers a run can have now are the ones a user asked for; the
    // manual label is what every button press records.
    expect(syncTriggerKey("manual")).toBe("aw_sync_trigger_manual");
    expect(syncTriggerKey("bind")).toBe("aw_sync_trigger_bind");
});
