export const SCHEMA_VERSION = 1;
export const MAX_BATCH = 500;
export const MAX_CIPHERTEXT_LENGTH = 16_384;
export const MIN_OPS = 2;
export const MAX_OPS = 4;
export const MIN_MEMORY = 32 * 1024 * 1024;
export const MAX_MEMORY = 64 * 1024 * 1024;

/** PIN unlock limits, mirrored by the Worker. */
export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 12;
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_COOLDOWN_MS = 60_000;
export const PIN_MAX_COOLDOWN_MS = 5 * 60_000;
export const PIN_MIN_ITERATIONS = 200_000;
export const PIN_MAX_ITERATIONS = 2_000_000;

/**
 * Attempts are counted per account: a second device does not hand an attacker
 * a fresh budget.
 */
export const PIN_ACCOUNT_MAX_ATTEMPTS = 10;
export const PIN_DEVICE_MAX_ATTEMPTS = 20;

/** Lock timing limits, mirrored by the Worker. */
export const MAX_IDLE_MINUTES = 12 * 60;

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
}

export interface VaultBatch {
    entries: EncryptedEntry[];
    missing: string[];
}

export interface VaultMutation {
    entry: EntryRevision;
    vaultRevision: number;
}

/**
 * What the Worker is willing to say about the PIN record before a guess.
 *
 * The ciphertext is in here only once a correct verifier has been presented:
 * `GET /vault/pin` answers `configured`, the derivation parameters, this
 * device's claim, and the attempt budget. A wrong PIN therefore never receives
 * material it could attack offline.
 */
export interface VaultPinState {
    /** Whether KV has a PIN record for the vault at all. */
    configured: boolean;
    /** Whether this device is the device the record is bound to. */
    thisDevice: boolean;
    /** Derivation parameters, so the client can derive before asking. */
    kdf?: { salt: string; iterations: number };
    attemptsRemaining: number;
    /** Unix ms; `0` or absent when the PIN is not locked out. */
    lockedUntil?: number;
    /** Set only after a correct verifier, or when the request is signed in. */
    box?: CipherBox & { verify: string };
}

export interface VaultPinAttempt extends Omit<VaultPinState, "box"> {
    box?: CipherBox & { verify: string };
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

/* -------------------------------------------------------------------------- */
/* Vault security, all of it kept in KV                                       */
/* -------------------------------------------------------------------------- */

/**
 * When the vault locks itself. Stored per account in KV, so the choice follows
 * the user to any device instead of living in one browser.
 *
 * - `followSession` is the floor and is always true: a refresh keeps the vault
 *   open while the administrator session lives, and signing out or losing the
 *   session locks it. It is not switchable, so an empty record can never mean
 *   "unlocked forever".
 * - `idleMinutes` locks after that many minutes without interaction; `0` off.
 * - `lockOnHidden` locks the moment the tab goes to the background.
 */
export interface VaultLockPolicy {
    followSession: true;
    idleMinutes: number;
    lockOnHidden: boolean;
}

export const defaultLockPolicy: VaultLockPolicy = {
    followSession: true,
    idleMinutes: 0,
    lockOnHidden: false,
};

const isIdleMinutes = (value: unknown): value is number =>
    isIntegerIn(value, 0, MAX_IDLE_MINUTES);

/** Unknown or damaged input falls back to the default, never to "never lock". */
export function normalizeLockPolicy(value: unknown): VaultLockPolicy {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return { ...defaultLockPolicy };
    const record = value as Record<string, unknown>;
    return {
        followSession: true,
        idleMinutes: isIdleMinutes(record.idleMinutes)
            ? record.idleMinutes
            : 0,
        lockOnHidden: record.lockOnHidden === true,
    };
}

/**
 * What this browser asked the vault for. No secret: two booleans.
 *
 * The Worker derives the lock deadline from `openedAt` plus the stored policy
 * and publishes it in `VaultRuntimeState`, so "unlocked since when" is a KV fact
 * rather than something a tab remembers.
 */
export interface VaultKeepState {
    /**
     * Whether this browser holds an open key. A proactive lock stores `false`
     * together with `masterOnly`, so the record has to accept both shapes;
     * `true` means the vault is open, `false` means KV was told to close it.
     */
    unlocked: boolean;
    /** Material in KV is already bound to an administrator session. */
    keep: boolean;
    /** Set by a proactive lock; cleared by the next master-password unlock. */
    masterOnly: boolean;
    /** Unix ms of that unlock. */
    openedAt: number;
}

export interface VaultRuntimeState {
    /** Whether the vault must be opened with the master password right now. */
    masterOnly: boolean;
    /** Android-style epoch ms after which this browser locks; `0` = no rule. */
    lockAt: number;
    /** Unix ms of the unlock the deadline was computed from, if any. */
    openedAt?: number;
    policy: VaultLockPolicy;
}

/**
 * One record per account and browser. Every string here is derived with the
 * account password, which the page gets from the HttpOnly session and the
 * Worker never sees, so a KV dump by itself proves nothing.
 */
export interface VaultDevice {
    /** HMAC(account key, "device"); what the client looks its record up by. */
    device: string;
    /** HMAC(account key, "marker"): inside the PIN tags, so the Worker cannot
     * recognise a guessed tag as its own device's, and a lost record cannot be
     * brute-forced offline. */
    marker: string;
    /** The seed label, sealed with the account key; the Worker stores the box
     * and never the plaintext. */
    torig: CipherBox;
    /** Unix ms; browsers with no write since this are pruned. */
    seenAt: number;
}

/**
 * The PIN box exactly as the client built it plus the two tags the Worker
 * compares.
 *
 * `tag` and `gen` are keyed by the PIN-derived key, so only the client can fill
 * them; the Worker compares them in constant time and counts the outcomes. Two
 * guesses on one record reuse the nonce, which is why a block invalidates the
 * record: from then on only the master password can set a new one.
 */
export interface VaultPinBox extends CipherBox {
    salt: string;
    iterations: number;
    /** Client-side search data: public stages, no key. */
    aux: string;
    tag: string;
    gen: string;
    /** True once any guess failed; the block in force may only guess this. */
    tainted?: boolean;
    blocked?: boolean;
}

/** What the Worker tells a client without a session, and after a WRITE. */
export interface VaultPinStatus {
    device?: VaultDevice;
    /** The label that goes into a PIN tag; inside the device record, so only
     * reachable with the account key. */
    deviceMarker?: string;
    /** The seed label, sealed; the other half of a PIN tag. */
    torig?: CipherBox;
    kdf: { salt: string; iterations: number };
    attemptsRemaining: number;
    lockedUntil: number;
    blocked: boolean;
    tainted: boolean;
}

/** What a successful WRITE returns. */
export interface VaultPinWriteResult extends VaultPinStatus {
    box: VaultPinBox;
}

/**
 * Everything a locked device receives after proving the account password. The
 * boxes are ciphertext under the PIN/account keys; no plaintext key is sent.
 */
export interface VaultUnlockContext {
    envelope: VaultEnvelope;
    vaultId: string;
    pin?: VaultPinBox;
    status: Omit<VaultPinStatus, "kdf"> & { kdf?: undefined };
    runtime: Omit<VaultRuntimeState, "policy"> & { policy?: undefined };
}

export const isVaultDevice = (value: unknown): value is VaultDevice =>
    hasFields(value, "device", "marker", "torig", "seenAt") &&
    isBase64(value.device, 32, 64) &&
    isBase64(value.marker, 32, 64) &&
    hasFields(value.torig, "ciphertext", "nonce") &&
    isBase64(value.torig.ciphertext, 16, 256) &&
    isBase64(value.torig.nonce, 12) &&
    typeof value.seenAt === "number" &&
    Number.isSafeInteger(value.seenAt);

export const isVaultPinBox = (value: unknown): value is VaultPinBox => {
    if (typeof value !== "object" || value === null) return false;
    const box = value as Partial<VaultPinBox> & Record<string, unknown>;
    return (
        isBase64(box.ciphertext, 48, 4096) &&
        isBase64(box.nonce, 24) &&
        isBase64(box.salt, 16) &&
        isIntegerIn(box.iterations, PIN_MIN_ITERATIONS, PIN_MAX_ITERATIONS) &&
        typeof box.aux === "string" &&
        box.aux.length <= 8192 &&
        isBase64(box.tag, 32) &&
        isBase64(box.gen, 32) &&
        (box.tainted === undefined || typeof box.tainted === "boolean") &&
        (box.blocked === undefined || typeof box.blocked === "boolean")
    );
};

export const isVaultKeepState = (value: unknown): value is VaultKeepState =>
    hasFields(value, "unlocked", "keep", "masterOnly", "openedAt") &&
    typeof value.unlocked === "boolean" &&
    typeof value.keep === "boolean" &&
    typeof value.masterOnly === "boolean" &&
    typeof value.openedAt === "number" &&
    Number.isSafeInteger(value.openedAt) &&
    value.openedAt > 0;
