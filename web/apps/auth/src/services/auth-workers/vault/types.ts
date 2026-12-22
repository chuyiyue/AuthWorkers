export const SCHEMA_VERSION = 1;
export const MAX_BATCH = 500;
export const MAX_CIPHERTEXT_LENGTH = 16_384;
export const MIN_OPS = 2;
export const MAX_OPS = 4;
export const MIN_MEMORY = 32 * 1024 * 1024;
export const MAX_MEMORY = 64 * 1024 * 1024;

export interface VaultOtp {
    issuer: string;
    account: string;
    secret: string;
    type: "totp" | "hotp" | "steam";
    digits: number;
    period: number;
    algorithm: "SHA1" | "SHA256" | "SHA512";
    counter?: number;
    tags?: string[];
    pinned?: boolean;
    note?: string;
    extra?: Record<string, unknown>;
}

export type SyncState = "synced" | "pending" | "conflict" | "local-only";
export type EnteDetachChoice = "keep" | "trash";

/**
 * What a data source is allowed to write.
 *
 * - `display` shows the source's codes and never copies them into this
 *   deployment's vault: the list is a view, nothing is stored.
 * - `mirror` copies every code of the source into the vault, which is what the
 *   vault backup and the export both read.
 *
 * The old store had no such field, and an unset field means the source was
 * already being mirrored, so `display` is the only thing that needs recording.
 */
export type SourceMode = "display" | "mirror";

export const DEFAULT_SOURCE_MODE: SourceMode = "mirror";

export const sourceModeOf = (provider?: { mode?: SourceMode }): SourceMode =>
    provider?.mode === "display" ? "display" : DEFAULT_SOURCE_MODE;

export const LOCAL_SOURCE_ID = "kv";
export const isSourceId = (value: unknown): value is string =>
    value === LOCAL_SOURCE_ID || isVaultId(value);

export interface VaultProvider {
    disconnected?: boolean;
    id: string;
    type: "kv" | "ente";
    displayName: string;
    note?: string;
    icon?: string;
    /** Absent on records written before this field existed; see `sourceModeOf`. */
    mode?: SourceMode;
    syncStatus: "idle" | "running" | "complete" | "error";
    lastSyncedAt?: number;
}

export type EnteProvider = Omit<
    VaultProvider,
    "syncStatus" | "lastSyncedAt"
> & { type: "ente" };

export interface RetiredEnteLink {
    sourceId: string;
    entityId: string;
    version?: number;
    choice?: EnteDetachChoice;
}

export interface VaultEntry extends VaultOtp {
    sourceId: string;
    syncTargetSourceId?: string;
    /**
     * Every source an entry of this deployment may be written to. Absent means
     * "whatever `syncTargetSourceId` and `syncWithEnte` say", which is what
     * entries written before multi-target sync was added carry.
     */
    syncTargetSourceIds?: string[];
    /**
     * Set on copies this deployment created from another entry. A copy is never
     * mirrored onward, so syncing cannot chain: `syncTargetSourceIds` is empty
     * on a copy and the sync engine ignores copies as a source of new writes.
     */
    mirroredFromEntryId?: string;
    /** The source `mirroredFromEntryId` belongs to, so a copy can be re-found. */
    mirroredFromSourceId?: string;
    retiredEnteLinks?: RetiredEnteLink[];
    id: string;
    syncWithEnte: boolean;
    enteEntityId?: string;
    trashedAt?: number | null;
    syncState: SyncState;
    lastSyncedAt?: number;
    origin: "kv" | "ente";
    syncBase?: { kvUpdatedAt: number; kvRevision: number; enteVersion: number };
    enteDetach?: EnteDetachChoice;
    enteTombstone?: boolean;
    syncCopyOf?: string;
    syncSourceEntry?: string;
    syncDestinationIds?: string[];
    displayOnly?: boolean;
    createdAt: number;
    updatedAt: number;
}

export interface CipherBox {
    ciphertext: string;
    nonce: string;
}

/**
 * The stored wrap of the master key.
 *
 * After the vault password was removed (Roye 09:11) nothing the user knows
 * seals this any more: it is sealed under a random 32-byte wrapping key that
 * exists only in memory during a migration, which is what makes the stored
 * envelope useless on its own. The entries are wrapped by the master key that
 * the *session* hands over (`GET /vault/key`), so this record no longer decides
 * whether a browser can open anything — it only has to survive a KV dump.
 *
 * `kdf` is kept on the wire, fixed at Argon2id with a random salt, because the
 * shape is shared with stored records; it is not used to derive anything.
 */
export interface VaultEnvelope extends CipherBox {
    version: typeof SCHEMA_VERSION;
    vaultId: string;
    kdf: {
        algorithm: "argon2id";
        salt: string;
        opsLimit: number;
        memLimit: number;
    };
}

export interface EntryRevision {
    id: string;
    revision: number;
    updatedAt: number;
}

export type EncryptedEntry = CipherBox & EntryRevision;

export interface VaultIndex {
    vaultRevision: number;
    entries: EntryRevision[];
}

export const MAX_VAULT_DISPLAY_NAME_LENGTH = 100;
export const MAX_VAULT_NOTE_LENGTH = 1000;

/** Non-sensitive vault labels stored as plaintext in KV. */
export interface VaultMetadata {
    displayName?: string;
    note?: string;
}

export interface VaultSnapshot extends VaultMetadata {
    providers?: EnteProvider[];
    envelope: VaultEnvelope;
    index: VaultIndex;
    vaultRevision: number;
}

export interface VaultStatus extends VaultMetadata {
    initialized: boolean;
    entryCount: number;
    vaultRevision: number;
    /**
     * False on a vault created before the vault password was removed: its
     * master key is still sealed under that password and the next visit asks
     * for it once. Absent means "not initialized", where the question does not
     * arise.
     */
    migrated?: boolean;
    /**
     * The vault exists but its index, envelope or key record is missing or does
     * not match; the screens offer the confirmed rebuild path instead of
     * treating the vault as merely unreachable.
     */
    damaged?: boolean;
}

/** What `GET /vault/key` answers: the master key for the signed-in tab. */
export interface VaultKeyHandover {
    vaultId: string;
    /** The master key, base64: 32 bytes, used in memory and never stored. */
    key: string;
}

export interface VaultBatch {
    entries: EncryptedEntry[];
    missing: string[];
}

export interface VaultMutation {
    entry: EntryRevision;
    vaultRevision: number;
}

export const isVaultId = (value: unknown): value is string =>
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        value,
    );

export const isIntegerIn = (
    value: unknown,
    min: number,
    max: number,
): value is number =>
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max;

export function hasFields(
    value: unknown,
    ...fields: string[]
): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        Object.keys(value).length === fields.length &&
        fields.every((key) => Object.hasOwn(value, key))
    );
}

export function isBase64(
    value: unknown,
    minBytes: number,
    maxBytes = minBytes,
): value is string {
    if (
        typeof value !== "string" ||
        value.length > Math.ceil(maxBytes / 3) * 4 ||
        value.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(value)
    )
        return false;
    try {
        const bytes = atob(value);
        return (
            bytes.length >= minBytes &&
            bytes.length <= maxBytes &&
            btoa(bytes) === value
        );
    } catch {
        return false;
    }
}

export const isVaultEnvelope = (value: unknown): value is VaultEnvelope =>
    hasFields(value, "version", "vaultId", "kdf", "ciphertext", "nonce") &&
    value.version === SCHEMA_VERSION &&
    isVaultId(value.vaultId) &&
    isBase64(value.ciphertext, 48) &&
    isBase64(value.nonce, 24) &&
    hasFields(value.kdf, "algorithm", "salt", "opsLimit", "memLimit") &&
    value.kdf.algorithm === "argon2id" &&
    isBase64(value.kdf.salt, 16) &&
    isIntegerIn(value.kdf.opsLimit, MIN_OPS, MAX_OPS) &&
    isIntegerIn(value.kdf.memLimit, MIN_MEMORY, MAX_MEMORY);
