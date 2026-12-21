import type { ExportEntry } from "./types";

export const localSourceId = "kv";

export const isSourceId = (value: unknown): value is string =>
    typeof value === "string" &&
    (value === localSourceId ||
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
            value,
        ));

export type BackupScope =
    { kind: "all" } | { kind: "sources"; sourceIds: readonly string[] };

export function selectBackupEntries(
    entries: readonly ExportEntry[],
    scope: BackupScope,
) {
    if (scope.kind === "all") return [...entries];
    if (!scope.sourceIds.length || !scope.sourceIds.every(isSourceId)) {
        throw new Error("Select at least one valid backup source");
    }
    const ids = new Set(scope.sourceIds);
    return entries.filter((entry) => ids.has(entry.sourceId ?? localSourceId));
}
