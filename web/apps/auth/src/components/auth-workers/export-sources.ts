import type { EntryRowModel } from "./ExportControls";
import type { ExportEntry } from "../../services/auth-workers/export/types";
import { localSourceId } from "../../services/auth-workers/export/types";
import log from "ente-base/log";

/**
 * The data sources the export and backup screens can read from.
 *
 * This module is the only place the export UI learns where entries live. It
 * does not implement a vault, a sync or a data source list: the KV line owns
 * the vault (`services/auth-workers/vault`, `useVaultSession`) and the Ente line
 * owns the read-only binding (`services/auth-workers/contract`). What is here is
 * the bridge between those two contracts and the export core's `ExportEntry`:
 *
 * - `kv` is this deployment's own vault. Its entries are already `ExportEntry`
 *   shaped, so the bridge only fills the fields the vault does not track
 *   (`createdAt`, `trashedAt`, `syncWithEnte`) with what the export core needs.
 *   Reading them needs the unlocked vault, so an unreadable vault is reported
 *   as such and the page tells the user to unlock it — never as an empty export.
 * - an Ente account is only offered when the Worker's `enteCloudRead` flag is
 *   on. Until then the row is present, disabled, and says why. Selecting it
 *   never falls back to the KV vault: exporting one account's codes while
 *   claiming to export another is worse than a disabled button.
 */
export type ExportSourceID = "kv" | "ente";

/** What the page may say about a source without revealing any entry. */
export interface ExportSourceReading {
    sourceId: string;
    kind: ExportSourceID;
    label: string;
    status: "ready" | "locked" | "unavailable" | "error";
    /** Why it cannot be read, when `status` is not `ready`. */
    reason?: string;
    entries: readonly ExportEntry[];
}

/** The subset of a vault entry this module consumes. */
interface VaultEntryLike {
    id: string;
    issuer: string;
    account: string;
    secret: string;
    type: "totp" | "hotp" | "steam";
    digits: number;
    period: number;
    algorithm: "SHA1" | "SHA256" | "SHA512";
    counter?: number;
    tags: readonly string[];
    note: string;
    pinned: boolean;
    updatedAt: number;
}

/**
 * Ids of the Ente accounts this deployment has bound, keyed by the `sourceId`
 * that the KV line assigns. Empty until the Ente line publishes bindings; the
 * export core accepts any v4 UUID as a source partition, so nothing here
 * invents one.
 */
export type EnteBindings = readonly {
    sourceId: string;
    label: string;
}[];

export const isSyncableVaultEntry = (entry: VaultEntryLike) =>
    !!entry.id && !!entry.secret;

/**
 * `VaultEntry` → `ExportEntry`.
 *
 * The vault keeps the fields a code list needs and nothing else: no creation
 * time, no trash marker and no sync flag, because v0.2 does not have those
 * columns yet. Rather than fabricate them silently, the mapping fills
 * `createdAt` from the last update, leaves `trashedAt` unset (not trashed),
 * and leaves `syncWithEnte` undefined, which means "not decided" to the sync
 * core rather than "off". `origin: "kv"` is true by construction.
 */
export const exportEntryFromVault = (entry: VaultEntryLike): ExportEntry => ({
    id: entry.id,
    sourceId: localSourceId,
    origin: "kv",
    issuer: entry.issuer,
    account: entry.account,
    secret: entry.secret,
    type: entry.type,
    digits: entry.digits,
    period: entry.period,
    algorithm: entry.algorithm,
    ...(entry.counter !== undefined ? { counter: entry.counter } : {}),
    ...(entry.tags.length ? { tags: [...entry.tags] } : {}),
    ...(entry.note ? { note: entry.note } : {}),
    ...(entry.pinned ? { pinned: true } : {}),
    createdAt: entry.updatedAt,
    updatedAt: entry.updatedAt,
});

/**
 * Reads one source. The caller passes in the reader so this module never holds
 * a password or a session: `readVault` is the KV line's `readVaultEntries`, and
 * the Ente reader is that line's read-only client.
 */
export interface ExportReaders {
    readVault: () => Promise<readonly VaultEntryLike[]>;
    /** Whether this tab currently holds the password the vault needs. */
    vaultUnlocked: boolean;
    /** Ente read capability, from the Worker's flag snapshot. */
    enteReadable: boolean;
    /** Bound Ente accounts, for one reading per account partition. */
    enteBindings: EnteBindings;
    /** Reads one bound Ente account, when the capability is on. */
    readEnte?: (
        sourceId: string,
    ) => Promise<readonly ExportEntry[] | undefined>;
}

/**
 * Reads every source the page is allowed to read.
 *
 * A failure in one source never blanks the others: the reading carries the
 * reason, and the page shows the rows it could read with the failure attached
 * to the row it could not. That is the difference between "nothing to export"
 * and "this source could not be read", and confusing the two in a backup screen
 * is how a user loses codes.
 */
export const readExportSources = async (
    readers: ExportReaders,
): Promise<ExportSourceReading[]> => {
    const readings: ExportSourceReading[] = [];

    if (!readers.vaultUnlocked) {
        readings.push({
            sourceId: localSourceId,
            kind: "kv",
            label: "kv",
            status: "locked",
            reason: "vault-locked",
            entries: [],
        });
    } else {
        try {
            const vaultEntries = await readers.readVault();
            readings.push({
                sourceId: localSourceId,
                kind: "kv",
                label: "kv",
                status: "ready",
                entries: vaultEntries.map((entry) =>
                    exportEntryFromVault(entry),
                ),
            });
        } catch (error) {
            log.warn("Could not read the vault for an export", error);
            readings.push({
                sourceId: localSourceId,
                kind: "kv",
                label: "kv",
                status: "error",
                reason: "vault-unreadable",
                entries: [],
            });
        }
    }

    for (const binding of readers.enteBindings) {
        if (!readers.enteReadable || !readers.readEnte) {
            readings.push({
                sourceId: binding.sourceId,
                kind: "ente",
                label: binding.label,
                status: "unavailable",
                reason: "ente-read-disabled",
                entries: [],
            });
            continue;
        }
        try {
            const entries = await readers.readEnte(binding.sourceId);
            readings.push(
                entries
                    ? {
                          sourceId: binding.sourceId,
                          kind: "ente",
                          label: binding.label,
                          status: "ready",
                          entries: entries.map((entry) => ({
                              ...entry,
                              sourceId: entry.sourceId ?? binding.sourceId,
                          })),
                      }
                    : {
                          sourceId: binding.sourceId,
                          kind: "ente",
                          label: binding.label,
                          status: "unavailable",
                          reason: "ente-read-unavailable",
                          entries: [],
                      },
            );
        } catch (error) {
            log.warn("Could not read an Ente account for an export", error);
            readings.push({
                sourceId: binding.sourceId,
                kind: "ente",
                label: binding.label,
                status: "error",
                reason: "ente-read-failed",
                entries: [],
            });
        }
    }

    return readings;
};

/** Every entry of every source that was read, in source order. */
export const entriesOf = (readings: readonly ExportSourceReading[]) =>
    readings.flatMap((reading) => reading.entries);

/**
 * Entries of the selected sources only. `all` is the brief's default: every
 * source, including entries whose Ente sync is off and entries in the trash,
 * because a backup that silently skips part of the vault is not a backup.
 */
export const selectEntries = (
    readings: readonly ExportSourceReading[],
    scope: "all" | readonly string[],
) =>
    readings
        .filter(
            (reading) =>
                scope === "all" || scope.includes(reading.sourceId),
        )
        .flatMap((reading) => reading.entries);

/** Counts the page shows above the entry list: trashed entries included. */
export const scopeSummary = (entries: readonly ExportEntry[]) => ({
    total: entries.length,
    trashed: entries.filter((entry) => (entry.trashedAt ?? null) !== null).length,
    notSynced: entries.filter((entry) => entry.syncWithEnte === false).length,
    sources: new Set(
        entries.map((entry) => entry.sourceId ?? localSourceId),
    ).size,
});

let demoReadings: (() => ExportSourceReading[]) | undefined;

/**
 * Installs synthetic readings for the screenshot harness. Never called by app
 * code; only the demo route (`src/pages/export-demo.tsx`) sets it, and only in a
 * `next dev` run started with the demo flag.
 */
export const setDemoSourceReadings = (
    reader: (() => ExportSourceReading[]) | undefined,
) => {
    demoReadings = reader;
};

/** The subset of the KV line's session module this page needs. */
interface VaultSessionModule {
    isUnlocked: () => boolean;
    readVaultEntries: () => Promise<readonly VaultEntryLike[]>;
}

/**
 * Resolves the KV line's session module at call time.
 *
 * Imported dynamically rather than statically because it does not exist on this
 * branch yet: the export page must render and explain "the vault is not
 * available" instead of failing to load at all. When the line lands, the same
 * import resolves and the reading starts working with no change here.
 */
const loadVaultSession = async (): Promise<VaultSessionModule | undefined> => {
    try {
        return await import("../../services/auth-workers/vault/vault-session");
    } catch (error) {
        log.warn("Vault session module is not available in this build", error);
        return undefined;
    }
};

/**
 * Reads every source the page may read.
 *
 * The vault reader comes from the KV line's session module, so this module never
 * touches a password: it asks whether the vault is unlocked and, if it is, for
 * its entries. An Ente account is only read when the Worker says the Ente read
 * flag is on and a binding exists; the flags are read separately by the page.
 */
export const readSources = async (): Promise<readonly ExportSourceReading[]> => {
    // The screenshot harness swaps the reader here instead of monkey-patching a
    // module, so the demo route exercises the same call path as the app.
    if (demoReadings) return demoReadings();
    const session = await loadVaultSession();
    if (!session) {
        return [
            {
                sourceId: localSourceId,
                kind: "kv",
                label: "kv",
                status: "unavailable",
                reason: "vault-unavailable",
                entries: [],
            },
        ];
    }
    try {
        return await readExportSources({
            vaultUnlocked: session.isUnlocked(),
            readVault: async () => await session.readVaultEntries(),
            // The Ente read line publishes its reader with the binding. Until it
            // does, there is nothing to read and no row to offer: an account row
            // with no binding would be a button that cannot work.
            enteReadable: false,
            enteBindings: [],
        });
    } catch (error) {
        log.warn("Could not read the export sources", error);
        return [
            {
                sourceId: localSourceId,
                kind: "kv",
                label: "kv",
                status: "error",
                reason: "vault-unreadable",
                entries: [],
            },
        ];
    }
};

/**
 * One row per entry, with the source label and the flags the picker shows.
 * Secrets stay out of this shape on purpose: a picker only needs identity, and
 * a secret in a scrollable list is how it ends up in a screenshot.
 */
export const entryRows = (
    readings: readonly ExportSourceReading[],
    entries: readonly ExportEntry[],
): EntryRowModel[] => {
    const labels = new Map(readings.map((r) => [r.sourceId, r.label]));
    return entries.map((entry) => {
        const sourceId = entry.sourceId ?? localSourceId;
        return {
            id: entry.id,
            issuer: entry.issuer,
            account: entry.account,
            type: entry.type,
            sourceId,
            sourceLabel: labels.get(sourceId) ?? sourceId,
            trashed: (entry.trashedAt ?? null) !== null,
            notSynced: entry.syncWithEnte === false,
        };
    });
};
