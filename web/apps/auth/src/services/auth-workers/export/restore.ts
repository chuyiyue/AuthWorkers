import { decryptBackup } from "./backup";
import { decryptEnteEncryptedExport } from "./ente-json";
import { buildImportPlan } from "./import-plan";
import { parseOtpAuthUri } from "./otp";
import { csvColumns } from "./plaintext";
import { isSourceId, localSourceId } from "./sources";
import type { ExportEntry } from "./types";
import { isRecord, maxBackupFileBytes, parseBackupJSON } from "./validation";

const stringColumns = new Set<string>([
    "issuer",
    "account",
    "secret",
    "type",
    "algorithm",
    "note",
    "id",
    "enteEntityId",
    "syncState",
    "origin",
    "enteDetach",
    "sourceId",
    "syncTargetSourceId",
    "syncCopyOf",
]);
const requiredStrings = new Set([
    "issuer",
    "account",
    "secret",
    "type",
    "algorithm",
    "id",
]);

function csvEntries(content: string): unknown[] {
    const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
    let header: string[] | undefined;
    let row: string[] = [];
    const entries: unknown[] = [];
    let offset = 0;
    while (offset < content.length || row.length) {
        cell.lastIndex = offset;
        const match = cell.exec(content);
        if (!match) throw new Error("Invalid backup CSV quoting");
        offset = cell.lastIndex;
        row.push(match[1]?.replaceAll('""', '"') ?? match[2]!);
        if (match[3] === ",") continue;
        if (!header) {
            header = row;
            const legacy = csvColumns.slice(0, -4);
            if (
                header.join(",") !== csvColumns.join(",") &&
                header.join(",") !== legacy.join(",")
            ) {
                throw new Error("Unsupported backup CSV header");
            }
        } else {
            const values = row;
            try {
                if (values.length !== header.length) throw new Error();
                entries.push(
                    Object.fromEntries(
                        header.flatMap((key, index) => {
                            const value = values[index]!;
                            if (stringColumns.has(key)) {
                                if (!value && !requiredStrings.has(key))
                                    return [];
                                return [
                                    [
                                        key,
                                        value.startsWith("'")
                                            ? value.slice(1)
                                            : value,
                                    ],
                                ];
                            }
                            return value
                                ? [[key, JSON.parse(value) as unknown]]
                                : [];
                        }),
                    ),
                );
            } catch {
                entries.push(null);
            }
        }
        row = [];
    }
    return entries;
}

const uriEntries = (content: string) =>
    content
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            try {
                return parseOtpAuthUri(line);
            } catch {
                return null;
            }
        });

function aegisEntry(row: unknown): unknown {
    if (!isRecord(row) || !isRecord(row.info)) return null;
    const { secret, digits, algo, period, counter } = row.info;
    return {
        issuer: row.issuer,
        account: row.name,
        type: row.type,
        secret,
        digits,
        algorithm: algo,
        period: period ?? (row.type === "totp" ? undefined : 30),
        counter,
        note: row.note,
        pinned: row.favorite,
    };
}

function twoFasEntry(row: unknown): unknown {
    if (!isRecord(row) || !isRecord(row.otp)) return null;
    const { otp } = row;
    const linked =
        typeof otp.link === "string" ? uriEntries(otp.link)[0] : undefined;
    const type =
        typeof otp.tokenType === "string"
            ? otp.tokenType.toLowerCase()
            : linked?.type;
    return {
        issuer: otp.issuer ?? linked?.issuer ?? "",
        account: otp.account ?? otp.label ?? linked?.account ?? row.name,
        type,
        secret: row.secret,
        digits: otp.digits ?? linked?.digits,
        algorithm: otp.algorithm ?? linked?.algorithm,
        period:
            otp.period ?? linked?.period ?? (type === "hotp" ? 30 : undefined),
        counter: otp.counter ?? linked?.counter,
        updatedAt: row.updatedAt,
    };
}

async function decodeRestore(content: string, password?: string) {
    if (
        content.length > maxBackupFileBytes ||
        new TextEncoder().encode(content).length > maxBackupFileBytes
    ) {
        throw new Error("Backup exceeds the 16 MiB file limit");
    }
    const input = content.replace(/^\uFEFF/u, "").trimStart();
    if (!input.trim() || /^otpauth:\/\//iu.test(input)) {
        return {
            format: "otpauth",
            entries: uriEntries(input),
            portable: true,
        } as const;
    }
    if (input.startsWith("issuer,")) {
        return { format: "csv", entries: csvEntries(input) } as const;
    }
    const value = parseBackupJSON(input);
    if (!isRecord(value)) throw new Error("Unsupported backup format");
    if (value.format === "auth-workers-backup") {
        if (!password) throw new RestorePasswordRequired("authbackup");
        return {
            format: "authbackup",
            entries: (await decryptBackup(input, password)).entries,
        } as const;
    }
    if (
        "encryptedData" in value &&
        "kdfParams" in value &&
        "encryptionNonce" in value
    ) {
        if (!password) throw new RestorePasswordRequired("ente-encrypted");
        return {
            format: "ente-encrypted",
            entries: uriEntries(
                await decryptEnteEncryptedExport(input, password),
            ),
            portable: true,
            experimental: true,
        } as const;
    }
    if (
        value.format === "auth-workers-export" &&
        value.version === 1 &&
        Array.isArray(value.entries)
    ) {
        return { format: "json", entries: value.entries as unknown[] } as const;
    }
    if (
        "header" in value &&
        isRecord(value.db) &&
        Array.isArray(value.db.entries)
    ) {
        return {
            format: "aegis",
            entries: value.db.entries.map(aegisEntry),
            portable: true,
            experimental: true,
        } as const;
    }
    if (
        value.schemaVersion === 4 &&
        Array.isArray(value.services) &&
        !value.servicesEncrypted &&
        !value.reference
    ) {
        return {
            format: "2fas",
            entries: value.services.map(twoFasEntry),
            portable: true,
            experimental: true,
        } as const;
    }
    throw new Error(
        "Unsupported backup format (including encrypted Aegis or 2FAS)",
    );
}

export class RestorePasswordRequired extends Error {
    constructor(readonly format: "authbackup" | "ente-encrypted") {
        super("Enter the backup password to preview this file");
    }
}

export async function previewRestore(
    content: string,
    existing: readonly ExportEntry[],
    options: {
        password?: string;
        destinationSourceId?: string;
        now?: number;
    } = {},
) {
    // A destination the caller names wins for every format: the user picked
    // where the codes go, and a sealed container that carries its own partition
    // must not quietly land somewhere else. With no destination named, a
    // portable format has no partition of its own and falls to the vault, while
    // a container keeps the partitions it was backed up from.
    const chosen = options.destinationSourceId;
    if (chosen !== undefined && !isSourceId(chosen))
        throw new Error("Invalid restore destination");
    const destination = chosen ?? localSourceId;
    const { format, entries, ...flags } = await decodeRestore(
        content,
        options.password,
    );
    const now = options.now ?? Date.now();
    const rows = entries.map((entry) => {
        if (!isRecord(entry)) return null;
        if ("portable" in flags) {
            const display = isRecord(entry.extra)
                ? entry.extra.codeDisplay
                : undefined;
            return {
                ...entry,
                ...(isRecord(display) && typeof display.trashed === "boolean"
                    ? { trashedAt: display.trashed ? now : null }
                    : {}),
                id: globalThis.crypto.randomUUID(),
                createdAt: now,
                updatedAt: entry.updatedAt ?? now,
                sourceId: destination,
            };
        }
        return {
            ...entry,
            sourceId: chosen ?? entry.sourceId ?? localSourceId,
        };
    });
    return {
        format,
        experimental: "experimental" in flags,
        plan: buildImportPlan(rows, existing),
    };
}
