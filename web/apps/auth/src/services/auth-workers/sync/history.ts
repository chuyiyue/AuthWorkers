import { openXChaCha, sealXChaCha } from "ente-base/crypto/xchacha";
import type { CipherBox } from "../vault/types";
import type { SyncResult } from "./engine";
import type { SyncFailure } from "./failure";

export const MAX_SYNC_HISTORY_ITEMS = 50;
/** Leaves comfortable headroom under the Worker's 32 KB ciphertext limit. */
const MAX_SYNC_HISTORY_BYTES = 20 * 1024;
const MAX_SOURCE_ID_LENGTH = 64;
const MAX_SOURCE_NAME_LENGTH = 100;

export type SyncTrigger = "manual" | "bind" | "open";
export type SyncSourceType = "ente" | "kv";
export type SyncHistoryFailure = SyncFailure | { kind: "expired" | "revoked" };

export interface SyncHistoryCounts {
    pulled: number;
    added: number;
    updated: number;
    /** Combined deleted + trashed count from the sync engine or mirror run. */
    removed: number;
    failed: number;
}

export interface SyncHistoryEntry {
    id: string;
    at: number;
    sourceId: string;
    sourceName: string;
    sourceType: SyncSourceType;
    trigger: SyncTrigger;
    ok: boolean;
    counts: SyncHistoryCounts;
    failure?: SyncHistoryFailure;
}

export type SyncHistoryRecordInput = Omit<SyncHistoryEntry, "id" | "at"> & {
    id?: string;
    at?: number;
};

const aad = (vaultId: string) =>
    JSON.stringify(["auth-workers:sync-history", vaultId, 1]);

const nonNegativeInt = (value: unknown) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0
        ? value
        : 0;

const trimmed = (value: unknown, max: number): string | undefined =>
    typeof value === "string" ? value.slice(0, max) : undefined;

export function emptySyncHistoryCounts(): SyncHistoryCounts {
    return { pulled: 0, added: 0, updated: 0, removed: 0, failed: 0 };
}

export function normalizeSyncHistoryFailure(
    raw: unknown,
): SyncHistoryFailure | undefined {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
        return undefined;
    const { kind, status } = raw as Record<string, unknown>;
    if (kind === "http") {
        if (
            typeof status === "number" &&
            Number.isSafeInteger(status) &&
            status >= 100 &&
            status <= 599
        ) {
            return { kind: "http", status };
        }
        return { kind: "response" };
    }
    if (
        kind === "network" ||
        kind === "decrypt" ||
        kind === "response" ||
        kind === "vault" ||
        kind === "cursor" ||
        kind === "expired" ||
        kind === "revoked"
    ) {
        return { kind };
    }
    return undefined;
}

function normalizeTrigger(raw: unknown): SyncTrigger | undefined {
    return raw === "manual" || raw === "bind" || raw === "open"
        ? raw
        : undefined;
}

function normalizeSourceType(raw: unknown): SyncSourceType | undefined {
    return raw === "ente" || raw === "kv" ? raw : undefined;
}

export function normalizeSyncHistoryEntry(
    raw: unknown,
): SyncHistoryEntry | undefined {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
        return undefined;
    const item = raw as Record<string, unknown>;
    const id = trimmed(item.id, 64);
    const sourceId = trimmed(item.sourceId, MAX_SOURCE_ID_LENGTH);
    const sourceName = trimmed(item.sourceName, MAX_SOURCE_NAME_LENGTH);
    const sourceType = normalizeSourceType(item.sourceType);
    const trigger = normalizeTrigger(item.trigger);
    const at =
        typeof item.at === "number" && Number.isSafeInteger(item.at) && item.at >= 0
            ? item.at
            : undefined;
    if (
        !id ||
        !sourceId ||
        sourceName === undefined ||
        !sourceType ||
        !trigger ||
        at === undefined ||
        typeof item.ok !== "boolean"
    ) {
        return undefined;
    }
    const rawCounts =
        typeof item.counts === "object" &&
        item.counts !== null &&
        !Array.isArray(item.counts)
            ? (item.counts as Record<string, unknown>)
            : {};
    const counts: SyncHistoryCounts = {
        pulled: nonNegativeInt(rawCounts.pulled),
        added: nonNegativeInt(rawCounts.added),
        updated: nonNegativeInt(rawCounts.updated),
        removed: nonNegativeInt(rawCounts.removed),
        failed: nonNegativeInt(rawCounts.failed),
    };
    const failure = normalizeSyncHistoryFailure(item.failure);
    return {
        id,
        at,
        sourceId,
        sourceName,
        sourceType,
        trigger,
        ok: item.ok,
        counts,
        ...(failure && { failure }),
    };
}

/** Drop invalid items, sort newest-first, and keep at most `limit` items. */
export function normalizeSyncHistory(
    raw: unknown,
    limit = MAX_SYNC_HISTORY_ITEMS,
): SyncHistoryEntry[] {
    if (!Array.isArray(raw)) return [];
    const byId = new Map<string, SyncHistoryEntry>();
    for (const item of raw) {
        const clean = normalizeSyncHistoryEntry(item);
        if (clean) byId.set(clean.id, clean);
    }
    return [...byId.values()]
        .sort((a, b) => b.at - a.at || b.id.localeCompare(a.id))
        .slice(0, limit);
}

/** Merge a new entry into existing history, deduped by id, newest-first, capped. */
export function appendSyncHistory(
    existing: readonly SyncHistoryEntry[],
    entry: SyncHistoryEntry,
    limit = MAX_SYNC_HISTORY_ITEMS,
): SyncHistoryEntry[] {
    return normalizeSyncHistory([...existing, entry], limit);
}

function encodeBounded(entries: readonly SyncHistoryEntry[]): Uint8Array {
    const encoder = new TextEncoder();
    const list = normalizeSyncHistory(entries);
    while (list.length > 0) {
        const bytes = encoder.encode(JSON.stringify(list));
        if (bytes.byteLength <= MAX_SYNC_HISTORY_BYTES) return bytes;
        bytes.fill(0);
        list.pop();
    }
    return encoder.encode("[]");
}

export async function encryptSyncHistory(
    entries: readonly SyncHistoryEntry[],
    vaultId: string,
    key: Uint8Array,
): Promise<CipherBox> {
    const bytes = encodeBounded(entries);
    try {
        return await sealXChaCha(bytes, aad(vaultId), key);
    } finally {
        bytes.fill(0);
    }
}

export async function decryptSyncHistory(
    box: CipherBox,
    vaultId: string,
    key: Uint8Array,
): Promise<SyncHistoryEntry[]> {
    const bytes = await openXChaCha(box, aad(vaultId), key);
    try {
        return normalizeSyncHistory(
            JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
        );
    } finally {
        bytes.fill(0);
    }
}

export interface SyncHistoryBoxResponse {
    box: CipherBox | null;
    revision: number;
}

export const readSyncHistory = async (
    fetchBox: () => Promise<SyncHistoryBoxResponse>,
    vaultId: string,
    key: Uint8Array,
): Promise<{ entries: SyncHistoryEntry[]; revision: number }> => {
    const { box, revision } = await fetchBox();
    if (!box) return { entries: [], revision };
    return { entries: await decryptSyncHistory(box, vaultId, key), revision };
};

export function syncHistoryFromResult(params: {
    sourceId: string;
    sourceName: string;
    sourceType?: SyncSourceType;
    trigger: SyncTrigger;
    result: SyncResult;
    at?: number;
}): SyncHistoryRecordInput {
    const { result } = params;
    const failure = normalizeSyncHistoryFailure(result.failure);
    const ok = result.state === "complete" && !failure;
    return {
        at: params.at ?? result.lastSyncAt ?? Date.now(),
        sourceId: params.sourceId,
        sourceName: params.sourceName.slice(0, MAX_SOURCE_NAME_LENGTH),
        sourceType: params.sourceType ?? "ente",
        trigger: params.trigger,
        ok,
        counts: {
            pulled: nonNegativeInt(result.pullCounts?.pulled),
            added: nonNegativeInt(result.counts.added),
            updated: nonNegativeInt(result.counts.updated),
            removed:
                nonNegativeInt(result.counts.deleted) +
                nonNegativeInt(result.counts.trashed),
            failed: nonNegativeInt(result.pullCounts?.failed),
        },
        ...(failure ? { failure } : ok ? {} : { failure: { kind: "vault" } }),
    };
}

export function syncHistoryFromMirror(params: {
    sourceId: string;
    sourceName: string;
    trigger?: SyncTrigger;
    counts?: { added: number; updated: number; trashed: number; total: number };
    failure?: SyncHistoryFailure;
    at?: number;
}): SyncHistoryRecordInput {
    const ok = !params.failure;
    return {
        at: params.at ?? Date.now(),
        sourceId: params.sourceId,
        sourceName: params.sourceName.slice(0, MAX_SOURCE_NAME_LENGTH),
        sourceType: "ente",
        trigger: params.trigger ?? "manual",
        ok,
        counts: {
            pulled: nonNegativeInt(params.counts?.total),
            added: nonNegativeInt(params.counts?.added),
            updated: nonNegativeInt(params.counts?.updated),
            removed: nonNegativeInt(params.counts?.trashed),
            failed: 0,
        },
        ...(params.failure && { failure: params.failure }),
    };
}

export function syncHistoryFromRestoration(params: {
    sourceId: string;
    sourceName: string;
    trigger: SyncTrigger;
    status: "expired" | "revoked" | "error";
    failure?: "decrypt" | "vault";
    at?: number;
}): SyncHistoryRecordInput {
    const failure: SyncHistoryFailure =
        params.status === "expired"
            ? { kind: "expired" }
            : params.status === "revoked"
              ? { kind: "revoked" }
              : { kind: params.failure ?? "vault" };
    return {
        at: params.at ?? Date.now(),
        sourceId: params.sourceId,
        sourceName: params.sourceName.slice(0, MAX_SOURCE_NAME_LENGTH),
        sourceType: "ente",
        trigger: params.trigger,
        ok: false,
        counts: emptySyncHistoryCounts(),
        failure,
    };
}

/** Map a failure classification to its i18n key and interpolation params. */
export function syncFailureCopy(failure: SyncHistoryFailure): {
    key: string;
    params?: Record<string, string | number>;
} {
    switch (failure.kind) {
        case "http":
            return failure.status === 401
                ? { key: "aw_sync_failure_rebind" }
                : { key: "aw_vault_sync_http", params: { status: failure.status } };
        case "revoked":
            return { key: "aw_sync_failure_revoked" };
        case "expired":
            return { key: "aw_sync_failure_expired" };
        case "network":
            return { key: "aw_vault_sync_network" };
        case "decrypt":
            return { key: "aw_vault_sync_decrypt" };
        case "response":
            return { key: "aw_vault_sync_response" };
        case "cursor":
            return { key: "aw_sync_failure_cursor" };
        case "vault":
            return { key: "aw_vault_sync_vault_error" };
    }
}

export function syncTriggerKey(trigger: SyncTrigger): string {
    switch (trigger) {
        case "manual":
            return "aw_sync_trigger_manual";
        case "bind":
            return "aw_sync_trigger_bind";
        case "open":
            return "aw_sync_trigger_open";
    }
}

export interface SyncHistoryRecorderPorts {
    vaultId: string;
    key: Uint8Array;
    get: () => Promise<SyncHistoryBoxResponse>;
    put: (box: CipherBox, baseRevision: number) => Promise<{ revision: number }>;
    isConflict: (error: unknown) => boolean;
    assertActive?: () => void;
    onUpdated?: (entries: SyncHistoryEntry[]) => void;
    onError?: (error: unknown) => void;
    maxItems?: number;
}

/**
 * Serialized read-merge-write recorder for encrypted sync history.
 *
 * Guarantees at most one PUT per sync event, serializes concurrent multi-source
 * appends through a promise chain, retries once on revision conflict, and
 * swallows errors so recording never breaks or stalls the sync itself.
 */
export function createSyncHistoryRecorder(ports: SyncHistoryRecorderPorts) {
    let queue = Promise.resolve();
    const limit = ports.maxItems ?? MAX_SYNC_HISTORY_ITEMS;

    const record = (input: SyncHistoryRecordInput): Promise<void> => {
        const entry: SyncHistoryEntry = {
            id: input.id ?? crypto.randomUUID(),
            at: input.at ?? Date.now(),
            sourceId: input.sourceId.slice(0, MAX_SOURCE_ID_LENGTH),
            sourceName: input.sourceName.slice(0, MAX_SOURCE_NAME_LENGTH),
            sourceType: input.sourceType,
            trigger: input.trigger,
            ok: input.ok,
            counts: {
                pulled: nonNegativeInt(input.counts.pulled),
                added: nonNegativeInt(input.counts.added),
                updated: nonNegativeInt(input.counts.updated),
                removed: nonNegativeInt(input.counts.removed),
                failed: nonNegativeInt(input.counts.failed),
            },
            ...(input.failure && { failure: input.failure }),
        };

        const run = async () => {
            try {
                for (let attempt = 0; attempt < 2; attempt++) {
                    ports.assertActive?.();
                    const { entries, revision } = await readSyncHistory(
                        ports.get,
                        ports.vaultId,
                        ports.key,
                    );
                    ports.assertActive?.();
                    const next = appendSyncHistory(entries, entry, limit);
                    const box = await encryptSyncHistory(
                        next,
                        ports.vaultId,
                        ports.key,
                    );
                    ports.assertActive?.();
                    try {
                        await ports.put(box, revision);
                        ports.assertActive?.();
                        ports.onUpdated?.(next);
                        return;
                    } catch (error) {
                        if (attempt === 0 && ports.isConflict(error)) continue;
                        throw error;
                    }
                }
            } catch (error) {
                ports.onError?.(error);
            }
        };

        const queued = queue.then(run, run);
        queue = queued.then(
            () => undefined,
            () => undefined,
        );
        return queued;
    };

    return { record };
}
