/**
 * Shapes used by the KV vault: the primary store for this deployment's own
 * codes.
 *
 * Line A owns the core (crypto, OTP, Worker routes). These declarations are the
 * UI-side transcription of the contract in the line A brief so the screens can
 * be written before the core lands; when `feat/kv-vault-core` merges, this file
 * is replaced by the same names coming from line A and the two call sites that
 * import `VaultEntry`/`VaultEntryInput` keep compiling. Nothing here derives,
 * wraps or unwraps a key: the session module owns the password and the entry
 * document is what the Worker stores.
 */

/** OTP algorithm, spelled as the `algorithm` query parameter of an otpauth URI. */
export type VaultOTPAlgorithm = "SHA1" | "SHA256" | "SHA512";

export type VaultEntryType = "totp" | "hotp";

/** Everything about an entry except its secret and its identity. */
export interface VaultEntryFields {
    issuer: string;
    account: string;
    type: VaultEntryType;
    /** Digits for TOTP/HOTP; 5 for Steam. */
    digits: number;
    algorithm: VaultOTPAlgorithm;
    /** TOTP only. */
    period: number;
    /** HOTP only; the next counter to spend. */
    counter?: number;
    tags: string[];
    note: string;
    pinned: boolean;
}

/**
 * One entry as the UI holds it after unlocking: the fields above, the secret in
 * memory, and the identity/timestamp columns the Worker keeps in clear so a
 * list can be rendered without decrypting anything else.
 */
export interface VaultEntry extends VaultEntryFields {
    id: string;
    secret: string;
    /** Epoch milliseconds, from the Worker row. */
    updatedAt: number;
}

/** Body of `POST /api/v1/vault/entries` and `PUT /api/v1/vault/entries/:id`. */
export interface VaultEntryInput extends VaultEntryFields {
    secret: string;
}

/** Answer to `GET /api/v1/vault/status`. */
export interface VaultStatus {
    /** False until the first `init`: the vault has never been created. */
    initialized: boolean;
    /** Rows the Worker currently holds; 0 while uninitialized. */
    entryCount: number;
    /** Epoch ms of the last write, or null when the vault is empty. */
    updatedAt: number | null;
}

/**
 * Editable vault metadata. `PATCH /api/v1/vault/meta` takes a partial update and
 * answers with the stored values, so the caller renders what the server kept
 * rather than what it sent.
 */
export interface VaultMeta {
    /** Display name of this deployment's own data source. */
    name: string;
    /** Free-form note shown under the name. */
    note: string;
}
