import { formatOtpAuthUri, parseOtpAuthUri } from "../vault/otp";
import {
    LOCAL_SOURCE_ID,
    type VaultEntry,
    type VaultOtp,
} from "../vault/types";
import { EnteReadError, type SyncFailure } from "./failure";
import type { PullCounts } from "./pull";

export interface SyncRow {
    entry: VaultEntry;
    revision: number;
}

/** Ente diff updatedAt in epoch microseconds, used as an opaque version. */
export type EnteRecord = { id: string; version: number } & (
    { uri: string; deleted?: false } | { deleted: true }
);

export type EnteMutation =
    | { kind: "create"; localId: string; uri: string }
    | {
          kind: "update" | "trash" | "restore";
          expected: EnteRecord;
          uri: string;
      };

export interface SyncPorts {
    sourceId: string;
    list(): SyncRow[];
    save(entry: VaultEntry, expectedRevision: number): Promise<unknown>;
    readEnte(): Promise<EnteRecord[]>;
    /** Fixture or future authenticated transport. Acks must carry the resulting diff version. */
    writeEnte?: (action: EnteMutation) => Promise<EnteRecord>;
    checkSession?(): void;
    mayWrite?(entry: VaultEntry): boolean;
}

export const enteCapabilities: Readonly<SyncCapabilities> = Object.freeze({
    enteWrite: false,
    enteDelete: false,
});
export interface SyncCapabilities {
    enteWrite: boolean;
    enteDelete: boolean;
}

/**
 * The one write capability a scan may use: none.
 *
 * Roye 2026-12-22 19:21: a scan (`syncNow`, a restore, a pull) only reads Ente
 * and writes KV. Writing back is a single-entry action the user takes on one
 * code, and the engine that scans has no way to know which row that is — so it
 * never writes, whatever flags its caller passes.
 */
export const scanCapabilities: SyncCapabilities = Object.freeze({
    enteWrite: false,
    enteDelete: false,
});

export const capabilitiesOf = (
    capabilities: SyncCapabilities = enteCapabilities,
): SyncCapabilities =>
    capabilities.enteWrite || capabilities.enteDelete
        ? scanCapabilities
        : capabilities;
export type ConflictChoice = "keep-kv" | "keep-ente" | "keep-both";
export interface SyncConflict {
    id: string;
    revision: number;
    enteVersion: number | null;
    reason:
        | "both-changed"
        | "no-common-version"
        | "remote-unavailable"
        | "version-regressed";
    choices: ConflictChoice[];
}
export interface SyncLog {
    at: number;
    id: string;
    action:
        | "import"
        | "pull"
        | "create"
        | "update"
        | "trash"
        | "restore"
        | "detach"
        | "conflict";
    result: "applied" | "pending" | "conflict" | "failed";
    conflict?: SyncConflict;
}
export interface SyncStatus {
    state: "idle" | "running" | "complete" | "error";
    lastSyncAt?: number;
    pending: number;
    conflicts: number;
    processed: number;
    total: number;
}
export interface SyncResult extends SyncStatus {
    failure?: SyncFailure;
    counts: {
        added: number;
        updated: number;
        deleted: number;
        trashed: number;
    };
    pullCounts?: PullCounts;
    log: SyncLog[];
    conflictItems: SyncConflict[];
    detachConfirmations: string[];
    targetChangeConfirmations: { id: string; sourceId: string }[];
}

export function decode(remote: Extract<EnteRecord, { uri: string }>) {
    const otp = parseOtpAuthUri(remote.uri);
    const display = (otp.extra?.codeDisplay ?? {}) as Record<string, unknown>;
    const { trashed, ...rest } = display;
    if (trashed !== undefined && typeof trashed !== "boolean")
        throw new Error("Invalid Ente trash state");
    if (otp.extra) {
        delete otp.extra.codeDisplay;
        if (Object.keys(rest).length) otp.extra.codeDisplay = rest;
        if (!Object.keys(otp.extra).length) delete otp.extra;
    }
    return { otp, trashed: trashed === true };
}

export function encode(entry: VaultOtp, trashed: boolean) {
    return formatOtpAuthUri({
        ...entry,
        extra: {
            ...entry.extra,
            codeDisplay: { ...(entry.extra?.codeDisplay as object), trashed },
        },
    });
}

export function createSyncEngine(
    ports: SyncPorts,
    capabilities: SyncCapabilities = enteCapabilities,
) {
    const { sourceId } = ports;
    // A scan never pushes, so a caller that asks for write flags gets none.
    capabilities = capabilitiesOf(capabilities);
    let status: SyncStatus = {
        state: "idle",
        pending: 0,
        conflicts: 0,
        processed: 0,
        total: 0,
    };
    let running: Promise<SyncResult> | undefined;
    /**
     * A row belongs to this source when any of its targets is this source.
     *
     * `syncTargetSourceIds` is the multi-target list; `syncTargetSourceId` is
     * the single-target field older entries still carry, and it stays the
     * authority when the list is absent so a record written by an older build
     * keeps syncing.
     *
     * A copy this deployment mirrored from another entry (`mirroredFromEntryId`)
     * is never pushed again, which is the loop guard: entry A mirroring to two
     * sources produces copies, and those copies must not then mirror onward.
     */
    const appliesTo = (entry: VaultEntry) =>
        entry.mirroredFromEntryId === undefined &&
        (entry.syncTargetSourceIds !== undefined
            ? entry.syncTargetSourceIds.includes(sourceId)
            : entry.syncTargetSourceId === sourceId);
    const pendingRetirement = (entry: VaultEntry) =>
        entry.retiredEnteLinks?.some(
            (link) => link.sourceId === sourceId && link.choice !== "keep",
        ) ?? false;
    const getSyncStatus = (): SyncStatus => {
        ports.checkSession?.();
        const rows = ports.list();
        return {
            ...status,
            pending: rows.filter(
                ({ entry }) =>
                    (appliesTo(entry) && entry.syncState === "pending") ||
                    pendingRetirement(entry),
            ).length,
            conflicts: rows.filter(
                ({ entry }) =>
                    appliesTo(entry) && entry.syncState === "conflict",
            ).length,
        };
    };

    async function run(
        resolution?: SyncConflict & { choice: ConflictChoice },
    ): Promise<SyncResult> {
        ports.checkSession?.();
        status = { ...status, state: "running", processed: 0, total: 0 };
        const log: SyncLog[] = [];
        const counts = { added: 0, updated: 0, deleted: 0, trashed: 0 };
        let failure: SyncFailure | undefined;
        const conflictItems: SyncConflict[] = [];
        const detachConfirmations: string[] = [];
        const targetChangeConfirmations: SyncResult["targetChangeConfirmations"] =
            [];
        let current: Pick<SyncLog, "id" | "action"> | undefined;
        const record = (
            id: string,
            action: SyncLog["action"],
            result: SyncLog["result"],
            conflict?: SyncConflict,
        ) =>
            log.push({
                at: Date.now(),
                id,
                action,
                result,
                ...(conflict && { conflict }),
            });

        const save = async (entry: VaultEntry, revision: number) => {
            ports.checkSession?.();
            await ports.save(entry, revision);
        };
        const setState = async (
            { entry, revision }: SyncRow,
            syncState: VaultEntry["syncState"],
        ) => {
            if (entry.syncState !== syncState)
                await save({ ...entry, syncState }, revision);
        };
        const acknowledge = (
            entry: VaultEntry,
            revision: number,
            remote: EnteRecord,
        ) =>
            save(
                {
                    ...entry,
                    enteEntityId: remote.id,
                    enteTombstone: remote.deleted === true,
                    syncState: entry.syncWithEnte ? "synced" : "local-only",
                    lastSyncedAt: Date.now(),
                    syncBase: {
                        kvUpdatedAt: entry.updatedAt,
                        kvRevision: revision + 1,
                        enteVersion: remote.version,
                    },
                },
                revision,
            );

        async function pull(remote: EnteRecord, row?: SyncRow) {
            const previous = row?.entry;
            const now = Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1);
            const decoded = remote.deleted ? undefined : decode(remote);
            if (!decoded && !previous) return;
            const {
                counter: _counter,
                tags: _tags,
                pinned: _pinned,
                note: _note,
                extra: _extra,
                ...base
            } = previous ?? {};
            const entry: VaultEntry = {
                ...(decoded ? { ...base, ...decoded.otp } : previous!),
                id: previous?.id ?? crypto.randomUUID(),
                createdAt: previous?.createdAt ?? now,
                updatedAt: now,
                origin: previous?.origin ?? "ente",
                sourceId: previous?.sourceId ?? sourceId,
                syncTargetSourceId: sourceId,
                // An entry imported from Ente belongs to that source only. It
                // is a first-class entry, not a copy, so it can itself be
                // pointed at other sources from the edit screen.
                syncTargetSourceIds: [sourceId],
                syncWithEnte: true,
                syncState: "synced",
                trashedAt:
                    !decoded || decoded.trashed
                        ? (previous?.trashedAt ?? now)
                        : null,
            };
            const action = previous ? "pull" : "import";
            current = { id: entry.id, action };
            await acknowledge(entry, row?.revision ?? 0, remote);
            if (remote.deleted) counts.deleted++;
            else if (decoded?.trashed) counts.trashed++;
            else if (previous) counts.updated++;
            else counts.added++;
            record(entry.id, action, "applied");
        }

        async function push(row: SyncRow, remote?: EnteRecord, detach = false) {
            const { entry, revision } = row;
            const trashed = detach || entry.trashedAt != null;
            const kind = !remote
                ? "create"
                : trashed
                  ? "trash"
                  : remote.deleted || decode(remote).trashed
                    ? "restore"
                    : "update";
            current = { id: entry.id, action: kind };
            const write = ports.writeEnte;
            if (
                ports.mayWrite?.(entry) === false ||
                !capabilities.enteWrite ||
                (trashed && !capabilities.enteDelete) ||
                !write
            ) {
                await setState(row, "pending");
                record(entry.id, kind, "pending");
                return;
            }
            ports.checkSession?.();
            const uri = encode(
                detach && remote && !remote.deleted
                    ? decode(remote).otp
                    : entry,
                trashed,
            );
            const ack = await write(
                remote && kind !== "create"
                    ? { kind, expected: remote, uri }
                    : { kind: "create", localId: entry.id, uri },
            );
            if (
                ack.deleted ||
                (remote &&
                    (ack.id !== remote.id || ack.version <= remote.version))
            )
                throw new Error("Invalid Ente write acknowledgement");
            await acknowledge(
                detach ? { ...entry, enteDetach: "keep" } : entry,
                revision,
                ack,
            );
            record(entry.id, kind, "applied");
        }

        async function conflict(
            row: SyncRow,
            reason: SyncConflict["reason"],
            remote?: EnteRecord,
        ) {
            const { entry, revision } = row;
            const choices: ConflictChoice[] =
                !remote || !entry.syncWithEnte
                    ? []
                    : remote.deleted
                      ? ["keep-ente"]
                      : ["keep-kv", "keep-ente", "keep-both"];
            if (
                remote &&
                resolution?.id === entry.id &&
                resolution.revision === revision &&
                resolution.enteVersion === remote.version &&
                choices.includes(resolution.choice)
            ) {
                if (resolution.choice === "keep-ente") return pull(remote, row);
                if (resolution.choice === "keep-both") {
                    const marker = `${entry.id}:${entry.updatedAt}:${remote.version}`;
                    if (
                        !ports
                            .list()
                            .some(({ entry }) => entry.syncCopyOf === marker)
                    ) {
                        await save(
                            {
                                ...entry,
                                id: crypto.randomUUID(),
                                origin: "kv",
                                sourceId: LOCAL_SOURCE_ID,
                                syncTargetSourceId: undefined,
                                syncTargetSourceIds: [],
                                mirroredFromEntryId: entry.id,
                                retiredEnteLinks: undefined,
                                syncWithEnte: false,
                                syncState: "local-only",
                                enteEntityId: undefined,
                                syncBase: undefined,
                                lastSyncedAt: undefined,
                                enteDetach: undefined,
                                enteTombstone: undefined,
                                syncCopyOf: marker,
                            },
                            0,
                        );
                    }
                    await pull(remote, row);
                    return;
                }
                return push(row, remote);
            }
            await setState(row, "conflict");
            const item = {
                id: entry.id,
                revision: revision + Number(entry.syncState !== "conflict"),
                enteVersion: remote?.version ?? null,
                reason,
                choices,
            };
            conflictItems.push(item);
            record(entry.id, "conflict", "conflict", item);
        }

        try {
            const remotes = new Map(
                (await ports.readEnte()).map((remote) => [remote.id, remote]),
            );
            ports.checkSession?.();
            const allRows = ports.list();
            const rows = allRows.filter(({ entry }) => appliesTo(entry));
            const retiring = allRows.filter(({ entry }) =>
                pendingRetirement(entry),
            );
            const mapped = new Set(
                allRows.flatMap(({ entry }) => [
                    ...(appliesTo(entry) && entry.enteEntityId
                        ? [entry.enteEntityId]
                        : []),
                    ...(entry.retiredEnteLinks ?? [])
                        .filter((link) => link.sourceId === sourceId)
                        .map((link) => link.entityId),
                ]),
            );
            // An entity already owed to this source by a local entry is not
            // imported a second time. That covers `enteEntityId` (the entry owns
            // the row) and `syncDestinationIds` (the entry is a multi-select
            // copy target), so a synced copy never grows a nested duplicate of
            // the row it was created from. It also keeps the relation graph a
            // tree: a copy can never point at a copy.
            const owed = new Set(
                allRows.flatMap(({ entry }) => [
                    ...(entry.enteEntityId &&
                    entry.syncTargetSourceId === sourceId
                        ? [entry.enteEntityId]
                        : []),
                    ...(entry.syncDestinationIds?.includes(sourceId)
                        ? entry.enteEntityId
                            ? [entry.enteEntityId]
                            : []
                        : []),
                ]),
            );
            const imports = [...remotes.values()].filter(
                (remote) =>
                    !remote.deleted &&
                    !mapped.has(remote.id) &&
                    !owed.has(remote.id),
            );
            status.total = rows.length + imports.length + retiring.length;
            for (const { entry, revision } of retiring) {
                current = { id: entry.id, action: "detach" };
                const link = entry.retiredEnteLinks!.find(
                    (item) => item.sourceId === sourceId,
                )!;
                const remote = remotes.get(link.entityId);
                const write = ports.writeEnte;
                if (
                    ports.mayWrite?.(entry) === false ||
                    !link.choice ||
                    !remote ||
                    (!remote.deleted &&
                        !decode(remote).trashed &&
                        remote.version !== link.version)
                ) {
                    targetChangeConfirmations.push({ id: entry.id, sourceId });
                    record(entry.id, "detach", "pending");
                } else if (
                    !remote.deleted &&
                    !decode(remote).trashed &&
                    (!capabilities.enteWrite ||
                        !capabilities.enteDelete ||
                        !write)
                ) {
                    record(entry.id, "trash", "pending");
                } else {
                    if (!remote.deleted && !decode(remote).trashed && write) {
                        ports.checkSession?.();
                        const ack = await write({
                            kind: "trash",
                            expected: remote,
                            uri: encode(decode(remote).otp, true),
                        });
                        if (
                            ack.deleted ||
                            ack.id !== remote.id ||
                            ack.version <= remote.version
                        )
                            throw new Error(
                                "Invalid Ente write acknowledgement",
                            );
                    }
                    await save(
                        {
                            ...entry,
                            retiredEnteLinks: entry.retiredEnteLinks!.map(
                                (item) =>
                                    item === link
                                        ? { ...item, choice: "keep" }
                                        : item,
                            ),
                        },
                        revision,
                    );
                    record(entry.id, "detach", "applied");
                }
                status.processed++;
            }
            for (const row of rows) {
                current = undefined;
                const { entry, revision } = row;
                const remote = entry.enteEntityId
                    ? remotes.get(entry.enteEntityId)
                    : undefined;
                const base = entry.syncBase;
                if (!entry.syncWithEnte) {
                    if (entry.enteEntityId && !entry.enteDetach) {
                        detachConfirmations.push(entry.id);
                        await setState(row, "pending");
                        record(entry.id, "detach", "pending");
                    } else if (
                        entry.enteDetach === "trash" &&
                        remote &&
                        !remote.deleted &&
                        !decode(remote).trashed
                    ) {
                        if (base?.enteVersion !== remote.version)
                            await conflict(row, "both-changed", remote);
                        else await push(row, remote, true);
                    } else if (entry.enteDetach === "trash" && !remote) {
                        await conflict(row, "remote-unavailable");
                    } else if (entry.enteDetach === "trash" && remote) {
                        await save(
                            {
                                ...entry,
                                enteDetach: "keep",
                                syncState: "local-only",
                                enteTombstone: remote.deleted === true,
                            },
                            revision,
                        );
                        record(entry.id, "detach", "applied");
                    } else await setState(row, "local-only");
                } else if (!entry.enteEntityId) {
                    await push(row);
                } else if (!remote) {
                    await conflict(row, "remote-unavailable");
                } else if (!base) {
                    await conflict(row, "no-common-version", remote);
                } else if (
                    revision < base.kvRevision ||
                    entry.updatedAt < base.kvUpdatedAt ||
                    remote.version < base.enteVersion
                ) {
                    await conflict(row, "version-regressed", remote);
                } else {
                    const localChanged = entry.updatedAt > base.kvUpdatedAt;
                    const remoteChanged = remote.version > base.enteVersion;
                    if (
                        (localChanged && remoteChanged) ||
                        (localChanged && remote.deleted)
                    )
                        await conflict(row, "both-changed", remote);
                    else if (remoteChanged) await pull(remote, row);
                    else if (localChanged) await push(row, remote);
                    else await setState(row, "synced");
                }
                status.processed++;
            }
            for (const remote of imports) {
                await pull(remote);
                status.processed++;
            }
            status = { ...status, state: "complete", lastSyncAt: Date.now() };
        } catch (error) {
            failure =
                error instanceof EnteReadError
                    ? error.failure
                    : { kind: "vault" };
            if (current) record(current.id, current.action, "failed");
            status = { ...status, state: "error" };
        }
        return {
            ...getSyncStatus(),
            log,
            counts,
            ...(failure && { failure }),
            conflictItems,
            detachConfirmations,
            targetChangeConfirmations,
        };
    }

    const start = (resolution?: SyncConflict & { choice: ConflictChoice }) => {
        if (running) {
            if (resolution) throw new Error("Sync already running");
            return running;
        }
        running = run(resolution).finally(() => {
            running = undefined;
        });
        return running;
    };
    return {
        syncNow: () => start(),
        getSyncStatus,
        resolveConflict: (conflict: SyncConflict, choice: ConflictChoice) =>
            start({ ...conflict, choice }),
    };
}
