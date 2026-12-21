import { normalizeOtp, normalizeSecret } from "./otp";
import { isSourceId, localSourceId } from "./sources";
import type { ExportEntry } from "./types";
import { hasFields, isIntegerIn, isRecord } from "./validation";

interface ImportRow {
    index: number;
    entry: ExportEntry;
}

export interface ImportConflict extends ImportRow {
    existingIds: readonly string[];
    firstAdditionIndex?: number;
}

export interface ImportPlan {
    additions: readonly ImportRow[];
    conflicts: readonly ImportConflict[];
    duplicates: readonly ImportRow[];
    invalid: readonly { index: number; reason: string }[];
}

export type ImportStrategy = "skip" | "overwrite";
export type ImportWrite =
    | { action: "create"; entry: ExportEntry }
    | { action: "update"; targetId: string; entry: ExportEntry };

function validateEntry(value: unknown): ExportEntry {
    if (
        !isRecord(value) ||
        typeof value.id !== "string" ||
        !value.id.trim() ||
        typeof value.issuer !== "string" ||
        typeof value.account !== "string" ||
        typeof value.secret !== "string"
    ) {
        throw new Error("Missing or invalid entry identity or secret");
    }
    if (!isIntegerIn(value.createdAt, 0) || !isIntegerIn(value.updatedAt, 0)) {
        throw new Error("Invalid entry timestamps");
    }
    if (
        (value.tags !== undefined &&
            (!Array.isArray(value.tags) ||
                !value.tags.every(
                    (tag: unknown) => typeof tag === "string",
                ))) ||
        (value.note !== undefined && typeof value.note !== "string") ||
        (value.pinned !== undefined && typeof value.pinned !== "boolean") ||
        (value.extra !== undefined && !isRecord(value.extra)) ||
        (value.counter !== undefined && !isIntegerIn(value.counter, 0))
    ) {
        throw new Error("Invalid entry metadata or counter");
    }
    if (
        (value.sourceId !== undefined && !isSourceId(value.sourceId)) ||
        (value.syncTargetSourceId !== undefined &&
            !isSourceId(value.syncTargetSourceId)) ||
        (value.syncCopyOf !== undefined &&
            typeof value.syncCopyOf !== "string") ||
        (value.retiredEnteLinks !== undefined &&
            (!Array.isArray(value.retiredEnteLinks) ||
                !value.retiredEnteLinks.every(
                    (link: unknown) =>
                        isRecord(link) &&
                        isSourceId(link.sourceId) &&
                        typeof link.entityId === "string" &&
                        !!link.entityId.trim() &&
                        (link.version === undefined ||
                            isIntegerIn(link.version, 0)) &&
                        (link.choice === undefined ||
                            link.choice === "keep" ||
                            link.choice === "trash"),
                )))
    ) {
        throw new Error("Invalid source partition metadata");
    }
    const { syncBase } = value;
    if (
        (value.syncWithEnte !== undefined &&
            typeof value.syncWithEnte !== "boolean") ||
        (value.enteEntityId !== undefined &&
            (typeof value.enteEntityId !== "string" ||
                !value.enteEntityId.trim())) ||
        (value.trashedAt !== undefined &&
            value.trashedAt !== null &&
            !isIntegerIn(value.trashedAt, 0)) ||
        (value.lastSyncedAt !== undefined &&
            !isIntegerIn(value.lastSyncedAt, 0)) ||
        (value.origin !== undefined &&
            value.origin !== "ente" &&
            value.origin !== "kv") ||
        (value.syncState !== undefined &&
            !["synced", "pending", "conflict", "local-only"].includes(
                value.syncState as string,
            )) ||
        (value.enteDetach !== undefined &&
            value.enteDetach !== "keep" &&
            value.enteDetach !== "trash") ||
        (value.enteTombstone !== undefined &&
            typeof value.enteTombstone !== "boolean") ||
        (syncBase !== undefined &&
            (!hasFields(syncBase, "kvUpdatedAt", "kvRevision", "enteVersion") ||
                !isIntegerIn(syncBase.kvUpdatedAt, 0) ||
                !isIntegerIn(syncBase.kvRevision, 0) ||
                !isIntegerIn(syncBase.enteVersion, 0)))
    ) {
        throw new Error("Invalid sync or trash metadata");
    }
    const entry = value as unknown as ExportEntry;
    return normalizeOtp(entry);
}

const identity = (entry: ExportEntry) =>
    JSON.stringify([
        entry.sourceId ?? localSourceId,
        ...[entry.issuer, entry.account].map((part) =>
            part.trim().replace(/\s+/gu, " ").toLowerCase(),
        ),
    ]);

export function buildImportPlan(
    incoming: readonly unknown[],
    existing: readonly ExportEntry[],
): ImportPlan {
    const groups = new Map<
        string,
        {
            existingIds: string[];
            secrets: Set<string>;
            firstAdditionIndex?: number;
        }
    >();
    const additions: ImportRow[] = [];
    const conflicts: ImportConflict[] = [];
    const duplicates: ImportRow[] = [];
    const invalid: { index: number; reason: string }[] = [];
    for (const entry of existing) {
        const name = identity(entry);
        const group = groups.get(name) ?? {
            existingIds: [],
            secrets: new Set<string>(),
        };
        group.existingIds.push(entry.id);
        group.secrets.add(normalizeSecret(entry.secret));
        groups.set(name, group);
    }
    incoming.forEach((value, index) => {
        let entry: ExportEntry;
        try {
            entry = validateEntry(value);
        } catch (error) {
            invalid.push({
                index,
                reason:
                    error instanceof Error ? error.message : "Invalid entry",
            });
            return;
        }

        const name = identity(entry);
        const group = groups.get(name);
        const row = { index, entry };
        if (!group) {
            additions.push(row);
            groups.set(name, {
                existingIds: [],
                secrets: new Set([entry.secret]),
                firstAdditionIndex: index,
            });
        } else if (group.secrets.has(entry.secret)) {
            duplicates.push(row);
        } else {
            conflicts.push({
                ...row,
                existingIds: group.existingIds,
                firstAdditionIndex: group.firstAdditionIndex,
            });
            group.secrets.add(entry.secret);
        }
    });
    return { additions, conflicts, duplicates, invalid };
}

export function applyImportPlan(
    plan: ImportPlan,
    strategy: ImportStrategy,
    overwriteIndices?: ReadonlySet<number>,
): ImportWrite[] {
    const creates = new Map(
        plan.additions.map(({ index, entry }) => [index, entry]),
    );
    const updates = new Map<string, { targetId: string; entry: ExportEntry }>();
    if (strategy === "overwrite") {
        for (const {
            index,
            existingIds,
            firstAdditionIndex,
            entry,
        } of plan.conflicts) {
            if (overwriteIndices && !overwriteIndices.has(index)) continue;
            if (existingIds.length === 1) {
                const targetId = existingIds[0]!;
                updates.set(
                    JSON.stringify([entry.sourceId ?? localSourceId, targetId]),
                    { targetId, entry: { ...entry, id: targetId } },
                );
            } else if (firstAdditionIndex !== undefined) {
                creates.set(firstAdditionIndex, entry);
            }
        }
    }
    return [
        ...Array.from(creates.values(), (entry): ImportWrite => ({
            action: "create",
            entry,
        })),
        ...Array.from(updates.values(), ({ targetId, entry }): ImportWrite => ({
            action: "update",
            targetId,
            entry,
        })),
    ];
}
