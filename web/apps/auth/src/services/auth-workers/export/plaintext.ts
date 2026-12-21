import { formatOtpAuthUri } from "./otp";
import type { ExportEntry, ExportFile, PlaintextFormat } from "./types";

export const csvColumns = [
    "issuer",
    "account",
    "secret",
    "type",
    "digits",
    "period",
    "algorithm",
    "counter",
    "tags",
    "pinned",
    "note",
    "createdAt",
    "updatedAt",
    "id",
    "syncWithEnte",
    "trashedAt",
    "enteEntityId",
    "syncState",
    "lastSyncedAt",
    "origin",
    "syncBase",
    "enteDetach",
    "enteTombstone",
    "extra",
    "sourceId",
    "syncTargetSourceId",
    "retiredEnteLinks",
    "syncCopyOf",
] as const satisfies readonly (keyof ExportEntry)[];

function csvCell(value: ExportEntry[(typeof csvColumns)[number]]): string {
    let cell =
        value === undefined
            ? ""
            : typeof value === "string"
              ? value
              : JSON.stringify(value);
    // Keep literal apostrophes reversible and neutralize spreadsheet formulas.
    if (/^(?:\s*['=+@-]|[\t\r\n]|\s*[＝＋＠－])/u.test(cell)) cell = "'" + cell;
    return /[",\r\n]/.test(cell)
        ? '"' + cell.replaceAll('"', '""') + '"'
        : cell;
}

export function otpLines(
    entries: readonly ExportEntry[],
    ente: boolean,
): string {
    return (
        entries
            .map((entry) => {
                if (!ente) return formatOtpAuthUri(entry);
                const codeDisplay = {
                    ...(entry.extra?.codeDisplay as
                        Record<string, unknown> | undefined),
                    ...(entry.trashedAt !== undefined
                        ? { trashed: entry.trashedAt !== null }
                        : {}),
                };
                return formatOtpAuthUri({
                    ...entry,
                    extra: { ...entry.extra, codeDisplay },
                });
            })
            .join("\n") + (ente && entries.length ? "\n" : "")
    );
}

export function exportPlaintext(
    entries: readonly ExportEntry[],
    format: PlaintextFormat,
    now = new Date(),
): ExportFile {
    const timestamp = now.toISOString();
    const name = `auth-workers-${format}-${timestamp.replaceAll(":", "-")}`;
    switch (format) {
        case "json":
            return {
                filename: name + ".json",
                mimeType: "application/json",
                content: JSON.stringify(
                    {
                        format: "auth-workers-export",
                        version: 1,
                        exportedAt: timestamp,
                        entries,
                    },
                    null,
                    2,
                ),
            };
        case "csv":
            return {
                filename: name + ".csv",
                mimeType: "text/csv;charset=utf-8",
                content:
                    [
                        csvColumns.join(","),
                        ...entries.map((entry) =>
                            csvColumns
                                .map((key) => csvCell(entry[key]))
                                .join(","),
                        ),
                    ].join("\r\n") + "\r\n",
            };
        case "otpauth":
        case "ente-text":
            return {
                filename: name + ".txt",
                mimeType: "text/plain;charset=utf-8",
                content: otpLines(entries, format === "ente-text"),
            };
    }
}
