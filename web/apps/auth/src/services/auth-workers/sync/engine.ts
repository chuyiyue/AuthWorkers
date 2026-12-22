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
    { uri: string; deleted?: false; createdAt?: number } | { deleted: true }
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

/**
 * One explicit write request: one KV entry, one target Ente source.
 *
 * `intent` is not a hint, it is the authorisation: the engine refuses anything
 * that does not say `single-entry`, so a call site written by accident cannot
 * reach the transport. There is no list form of this type — that is what keeps
 * "sync now" from becoming an upload.
 */
export interface SyncExportRequest {
    entryId: string;
    sourceId: string;
    intent: "single-entry";
    /**
     * True only after the user has answered the question this raises: Ente
     * already holds a code with the same payload but this row has no mapping
     * for it. Adoption is the default; the flag exists so a caller can say "the
     * user chose to create a separate copy" and the claim is skipped.
     */
    confirmClaim?: boolean;
}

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

/**
 * What makes two rows the same code.
 *
 * A copy that has to find its remote twin, or that has to recognise the row it
 * already created, cannot compare ids: an id only exists after a successful
 * create, which is exactly the answer that gets lost. So the comparison is the
 * payload that produces the code — issuer, account, secret, type, digits,
 * period, algorithm, and for HOTP the counter — and nothing else. Tags, notes,
 * pinning and trash state are per-row bookkeeping and must not keep two copies
 * of one secret apart.
 */
export const fingerprint = (otp: VaultOtp) => {
    const parts = [
        otp.issuer,
        otp.account,
        otp.secret,
        otp.type,
        otp.type === "hotp" ? (otp.counter ?? 0) : "",
    ];
    const key = parts
        .map((part) => String(part).trim().toLowerCase().replace(/\s+/g, ""))
        .join("|");
    // Two 32-bit FNV-1a passes over the key, written as fixed-width hex: the
    // comparison is between strings of one length, so no issuer, account or
    // secret can shift a boundary and make two different codes look alike.
    let a = 0x811c9dc5;
    let b = 0x01000193;
    for (let index = 0; index < key.length; index++) {
        const code = key.charCodeAt(index);
        a = Math.imul(a ^ code, 0x01000193) >>> 0;
        b = Math.imul(b ^ (code + index), 0x01000193) >>> 0;
    }
    return `${a.toString(16).padStart(8, "0")}${b
        .toString(16)
        .padStart(8, "0")}:${String(otp.digits)}/${String(otp.period)}/${String(
        otp.algorithm,
    )}`;
};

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
    /**
     * A single-entry write reports the same two states a scan does, so the
     * screen that started it can show progress without knowing which path ran.
     */
    const setWriteState = (
        state: Extract<SyncStatus["state"], "running" | "idle">,
    ) => {
        status = { ...status, state };
    };
    const saveRow = (entry: VaultEntry, revision: number) =>
        ports.save(entry, revision);
    /** `save` plus the acknowledgement fields the sync bookkeeping needs. */
    const adopt = (entry: VaultEntry, revision: number, remote: EnteRecord) =>
        saveRow(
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
            // Roye 19:21 rule 1: a pull writes KV and nothing about the target
            // choice. A row that already exists keeps the targets the user set —
            // a target they removed must not come back — so only a row this pull
            // creates gets the source it was read from.
            const entry: VaultEntry = {
                ...(decoded ? { ...base, ...decoded.otp } : previous!),
                id: previous?.id ?? crypto.randomUUID(),
                createdAt: previous?.createdAt ?? now,
                updatedAt: now,
                origin: previous?.origin ?? "ente",
                sourceId: previous?.sourceId ?? sourceId,
                syncTargetSourceId: previous
                    ? previous.syncTargetSourceId
                    : sourceId,
                // An entry imported from Ente belongs to that source only. It
                // is a first-class entry, not a copy, so it can itself be
                // pointed at other sources from the edit screen.
                syncTargetSourceIds: previous
                    ? previous.syncTargetSourceIds
                    : [sourceId],
                syncWithEnte: previous ? previous.syncWithEnte : true,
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

        /**
         * One remote write, and the only place a transport is called.
         *
         * `create` is refused here on purpose. A create is the one mutation whose
         * id does not exist before the answer, so it is the only one that has to
         * look for an existing twin first — that lives in `exportEntry`, which is
         * reached by naming one entry and one target. A scan that somehow got
         * write flags therefore cannot create anything.
         */
        async function push(row: SyncRow, remote?: EnteRecord, detach = false) {
            const { entry, revision } = row;
            if (!remote) {
                await setState(row, "pending");
                record(entry.id, "create", "pending");
                return;
            }
            const trashed = detach || entry.trashedAt != null;
            const kind = trashed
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
                detach && !remote.deleted ? decode(remote).otp : entry,
                trashed,
            );
            const ack = await write({ kind, expected: remote, uri });
            if (
                ack.deleted ||
                ack.id !== remote.id ||
                ack.version <= remote.version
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
            const remotes = await readRemotes();
            ports.checkSession?.();
            const allRows = ports.list();
            const rows = allRows.filter(({ entry }) => appliesTo(entry));
            const retiring = allRows.filter(({ entry }) =>
                pendingRetirement(entry),
            );
            /**
             * One Ente entity, one KV row — across every row and partition.
             *
             * This used to be "entities of the rows that apply to this source",
             * so re-pointing a row at another source, or reading the same
             * account under two partitions, dropped the mapping out of the set
             * and the next scan imported the same entity as a new row with a new
             * UUID. The id is global, so the check is global: any row that names
             * the entity at all owns it, whatever its targets say now.
             */
            const owned = new Set(
                allRows.flatMap(({ entry }) => [
                    ...(entry.enteEntityId ? [entry.enteEntityId] : []),
                    // An entity this row used to be joined to is spoken for too:
                    // a target the user removed must not come back as an import.
                    ...(entry.retiredEnteLinks ?? []).map(
                        (link) => link.entityId,
                    ),
                ]),
            );
            /**
             * A code this deployment already stores matches the entity that
             * produced it, even when no row names the id.
             *
             * Without this, a row whose mapping was lost — an edit that reset
             * the target, a partition read under a second account — let the same
             * code in again under a fresh UUID. The code is the identity; the
             * entity id is only the name it happens to carry here.
             */
            const occupied = new Set(
                allRows
                    .filter(({ entry }) => !entry.displayOnly)
                    .map(({ entry }) => fingerprint(entry)),
            );
            const imports = [...remotes.values()].filter(
                (remote) =>
                    !remote.deleted &&
                    !owned.has(remote.id) &&
                    !claimable(remote, occupied),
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
                // The claim is re-read per import: an import adds a row, and two
                // entities carrying one code must not both become rows.
                if (claimable(remote, occupied)) continue;
                await pull(remote);
                const code = liveCode(remote);
                if (code !== undefined) occupied.add(code);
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

    /**
     * The read half of one write: what Ente holds right now, as a map.
     *
     * A create has to answer "does Ente already have this code?" before it
     * posts, and an acknowledgement has to be read back before it is
     * trusted. Both read through the same port the scan reads through, so a
     * synthetic fixture measures the same code path as a real account.
     */
    async function readRemotes() {
        return new Map(
            (await ports.readEnte()).map((remote) => [remote.id, remote]),
        );
    }
    const liveCode = (remote: EnteRecord) => {
        if (remote.deleted) return undefined;
        try {
            const { otp } = decode(remote);
            return fingerprint(otp);
        } catch {
            return undefined;
        }
    };
    /**
     * True when this entity carries a code the vault must not store again.
     *
     * The rule is one code, one row: an entity is claimed when a live KV row
     * already has that payload, or when an earlier entity in the same scan has
     * it. A trashed entity has no payload worth storing, so it is skipped
     * without being counted as a claim.
     */
    const claimable = (remote: EnteRecord, occupied: Set<string>) => {
        if (remote.deleted) return false;
        const code = liveCode(remote);
        return code !== undefined && occupied.has(code);
    };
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

    /**
     * Roye 19:21 rule 3: one explicitly chosen KV entry, one target source.
     *
     * This is the only path in the engine that can write to Ente, and nothing
     * calls it on its own: no scan, no restore, no pull, no conflict resolution.
     * The caller names a row and a source; everything else is checked here,
     * in this order, before a byte of a code is encoded:
     *
     * - the row exists and belongs to this source (`appliesTo`), so a source can
     *   only be told about an entry that is pointed at it;
     * - the row is a KV row, not a display row, not a mirror copy, not an Ente
     *   import being pushed back to where it came from;
     * - the target is not the row's own source, and the row is not trashed;
     * - the row's targets still name this source, because the write is for a
     *   target the user selected and not for one that merely exists.
     *
     * `intent` is the marker the vault session sets when the user acts on one
     * row. Without it this refuses, so a caller cannot reach the transport by
     * accident.
     */
    async function exportEntry(request: SyncExportRequest) {
        ports.checkSession?.();
        const { entryId, sourceId: targetId, intent, confirmClaim } = request;
        if (intent !== "single-entry")
            throw new Error("Not an explicit request");
        if (targetId !== sourceId) throw new Error("Target is not this source");
        const row = ports.list().find(({ entry }) => entry.id === entryId);
        if (!row) throw new Error("Vault entry not found");
        const entry = row.entry;
        if (!appliesTo(entry)) throw new Error("Target is not selected here");
        if (entry.displayOnly) throw new Error("A display row cannot be sent");
        if (entry.mirroredFromEntryId !== undefined)
            throw new Error("A mirrored copy cannot be sent");
        if (entry.syncSourceEntry !== undefined)
            throw new Error("A copy cannot be sent");
        if (entry.sourceId !== LOCAL_SOURCE_ID)
            throw new Error("Only a KV entry can be sent");
        if (entry.sourceId === targetId)
            throw new Error("Target must differ from the source");
        if (!entry.syncWithEnte) throw new Error("This entry is not targeted");
        if (entry.trashedAt != null)
            throw new Error("A trashed entry cannot be sent");
        if (ports.mayWrite?.(entry) === false)
            throw new Error("Writing is off");
        const write = ports.writeEnte;
        if (!write) throw new Error("Ente transport unavailable");
        setWriteState("running");
        try {
            const remotes = await readRemotes();
            const remote = entry.enteEntityId
                ? remotes.get(entry.enteEntityId)
                : undefined;
            if (remote) {
                // The update half is naturally idempotent: the entity already
                // exists and the payload is checked against the version it was
                // read at, so a retry cannot add a second row.
                const ack = await write({
                    kind: "update",
                    expected: remote,
                    uri: encode(entry, false),
                });
                if (
                    ack.deleted ||
                    ack.id !== remote.id ||
                    ack.version <= remote.version
                )
                    throw new Error("Invalid Ente write acknowledgement");
                await adopt(entry, row.revision, ack);
                return { outcome: "updated" as const, enteEntityId: remote.id };
            }
            /**
             * A create has no id until the server answers, so the claim happens
             * before the POST: if Ente already holds this exact code, the row
             * adopts that entity instead of adding another copy. And if the id
             * does come back but the local save fails, the claim is re-read
             * before the error is handed back — the retry then finds the entity
             * by its payload and adopts it, so the copies stop here instead of
             * doubling on every attempt.
             */
            const claim = (current: Map<string, EnteRecord>) =>
                [...current.values()]
                    .filter((record) => record.deleted !== true)
                    .find((record) => liveCode(record) === fingerprint(entry));
            if (!confirmClaim) {
                const found = claim(remotes);
                if (found) {
                    await adopt(entry, row.revision, found);
                    return {
                        outcome: "claimed" as const,
                        enteEntityId: found.id,
                    };
                }
            }
            try {
                const ack = await write({
                    kind: "create",
                    localId: entry.id,
                    uri: encode(entry, false),
                });
                if (ack.deleted || ack.id === "")
                    throw new Error("Invalid Ente write acknowledgement");
                await adopt(entry, row.revision, ack);
                return { outcome: "created" as const, enteEntityId: ack.id };
            } catch (error) {
                // The row may have been saved by the server before the local
                // save failed. Reading it back and adopting the mapping is what
                // stops the retry from creating the same code twice.
                await readRemotes()
                    .then(async (current) => {
                        const found = claim(current);
                        if (found) await adopt(entry, row.revision, found);
                    })
                    .catch(() => undefined);
                throw error;
            }
        } finally {
            setWriteState("idle");
        }
    }

    return {
        syncNow: () => start(),
        getSyncStatus,
        resolveConflict: (conflict: SyncConflict, choice: ConflictChoice) =>
            start({ ...conflict, choice }),
        exportEntry,
    };
}
