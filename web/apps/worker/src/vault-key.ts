import { base64, unbase64, utf8 } from "./password";

/**
 * The vault master key, wrapped for the account sign-in and stored in KV.
 *
 * Roye 2026-12-22 09:11: 「把保险库密码和 PIN 功能去掉，本来有账户密码就行了」.
 * The vault password and the PIN are gone, so the key that opens the entries has
 * to be reachable from the one credential that is left — the administrator
 * sign-in — and the coordinator's design ruling (09:12) fixes where it is
 * kept: KV, wrapped by the Worker under a key derived from `SESSION_SECRET`,
 * handed to a *valid administrator session* and to nothing else.
 *
 * What that changes, stated plainly because it is the whole threat model now:
 *
 * - The Worker can unwrap the master key. It does not store any entry, any
 *   secret and any plaintext: entries are XChaCha20-Poly1305 boxes the client
 *   writes, and decryption still happens only in the browser. But the Worker
 *   holds `SESSION_SECRET`, so a dump of KV *plus* that secret yields the key.
 * - The account password is therefore the single line of defence for the whole
 *   vault. That is the decision, not an oversight.
 * - `SESSION_SECRET` no longer only signs cookies: rotating it also makes the
 *   wrapped key unreadable. `SESSION_SECRET_PREVIOUS` is read as a fallback and
 *   the key is re-wrapped under the current secret on the next successful read,
 *   so a rotation is recoverable as long as the old value is kept for one visit.
 *
 * The record is one per deployment, in KV under `vault:key`:
 *
 *   { format: 1, vaultId, ciphertext, nonce, wrappedAt }
 *
 * The box is AES-256-GCM under HKDF-ish HMAC derivation of `SESSION_SECRET`,
 * which is the same primitive and the same WebCrypto subset the session cookie
 * already uses, so nothing new is imported for the vault's cryptography.
 */

export const WRAP_FORMAT = 1;

/** One record per account deployment; the envelope's id names the vault. */
export const WRAP_KEY = "vault:key";

/** The record that says the one-time migration has been done. */
export const KEY_MIGRATION_KEY = (vaultId: string) => `vault:key:migrated:${vaultId}`;

const WRAP_LABEL = "auth-workers:vault-key-wrap:v1";
const AAD_LABEL = "auth-workers:vault-key-aad";

/** 32-byte master key: the same size `crypto.ts` generates for a new vault. */
export const KEY_BYTES = 32;

export interface WrappedVaultKey {
    format: number;
    vaultId: string;
    /** AES-GCM ciphertext of the master key, base64. */
    ciphertext: string;
    /** 12-byte IV, base64. */
    nonce: string;
    /** Unix ms of the wrap, so a stale one can be recognised. */
    wrappedAt: number;
}

/** Only direct key operations are needed, like every other KV reader here. */
export interface KeyKV {
    get(key: string, type: "json"): Promise<unknown>;
    put(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}

const bufferSource = (bytes: Uint8Array) =>
    bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

/**
 * The wrapping key, derived from the deployment secret.
 *
 * HMAC-SHA256 over a fixed label is a one-way expand of a secret that has
 * entropy already, which is the same construction the session cookie uses; no
 * new primitive is introduced and there is nothing to store per deployment.
 */
async function wrapKey(secret: string) {
    const material = await crypto.subtle.importKey(
        "raw",
        utf8.encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
    );
    const bits = await crypto.subtle.sign("HMAC", material, utf8.encode(WRAP_LABEL));
    return crypto.subtle.importKey(
        "raw",
        new Uint8Array(bits),
        { name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"],
    );
}

const aad = (vaultId: string) => utf8.encode(`${AAD_LABEL}:${vaultId}`);

export async function sealVaultKey(
    secret: string,
    vaultId: string,
    key: Uint8Array,
): Promise<WrappedVaultKey> {
    if (key.length !== KEY_BYTES) throw new Error("Invalid vault key length");
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
        await crypto.subtle.encrypt(
            {
                name: "AES-GCM",
                iv: nonce,
                additionalData: aad(vaultId),
            },
            await wrapKey(secret),
            bufferSource(key),
        ),
    );
    return {
        format: WRAP_FORMAT,
        vaultId,
        ciphertext: base64(ciphertext),
        nonce: base64(nonce),
        wrappedAt: Date.now(),
    };
}

/** `undefined` when the secret is not the one the record was sealed with. */
export async function openVaultKey(
    secret: string,
    record: WrappedVaultKey,
): Promise<Uint8Array | undefined> {
    try {
        const bytes = new Uint8Array(
            await crypto.subtle.decrypt(
                {
                    name: "AES-GCM",
                    iv: unbase64(record.nonce),
                    additionalData: aad(record.vaultId),
                },
                await wrapKey(secret),
                bufferSource(unbase64(record.ciphertext)),
            ),
        );
        return bytes.length === KEY_BYTES ? bytes : undefined;
    } catch {
        return undefined;
    }
}

const isBase64 = (value: unknown, bytes: number) => {
    if (typeof value !== "string") return false;
    const expected = Math.ceil(bytes / 3) * 4;
    if (value.length !== expected) return false;
    try {
        return unbase64(value).length === bytes;
    } catch {
        return false;
    }
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Exact shape only: a record with an extra field is treated as damaged. */
export function isWrappedVaultKey(value: unknown): value is WrappedVaultKey {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return (
        keys.join(",") === "ciphertext,format,nonce,vaultId,wrappedAt" &&
        record.format === WRAP_FORMAT &&
        typeof record.vaultId === "string" &&
        UUID.test(record.vaultId) &&
        // 32 bytes sealed by AES-GCM, which appends its 16-byte tag.
        isBase64(record.ciphertext, KEY_BYTES + 16) &&
        isBase64(record.nonce, 12) &&
        typeof record.wrappedAt === "number" &&
        Number.isSafeInteger(record.wrappedAt) &&
        record.wrappedAt > 0
    );
}

export interface StoredKey {
    /** The record as stored, so it can be compared or re-wrapped. */
    record: WrappedVaultKey;
    /** The master key, which the caller must zero when it is done. */
    key: Uint8Array;
    /** True when the previous secret opened it and it still needs a re-wrap. */
    legacySecret: boolean;
}

/**
 * Reads the record and opens it with the current secret, then with the previous
 * one.
 *
 * `unreadable` distinguishes "there is no record" (a vault that has not been
 * migrated) from "there is one and neither secret opens it" (a rotated secret
 * with no fallback, or a damaged record), because the client has to say
 * different things about the two.
 */
export async function readVaultKey(
    kv: KeyKV,
    secret: string | undefined,
    previousSecret: string | undefined,
): Promise<StoredKey | undefined | "unreadable"> {
    const stored = await kv.get(WRAP_KEY, "json");
    if (stored == null) return undefined;
    if (!isWrappedVaultKey(stored)) return "unreadable";
    for (const [value, legacySecret] of [
        [secret, false],
        [previousSecret, true],
    ] as const) {
        if (!value) continue;
        const key = await openVaultKey(value, stored);
        if (key) return { record: stored, key, legacySecret };
    }
    return "unreadable";
}

export async function writeVaultKey(kv: KeyKV, record: WrappedVaultKey) {
    await kv.put(WRAP_KEY, JSON.stringify(record));
}

/**
 * The one-time migration marker.
 *
 * It is written *after* the key record, and it is written inside the same
 * `migrated` flag the vault meta carries, so a reader can tell three states
 * apart: no record (never migrated), record but no marker (migration started and
 * did not finish), record and marker (done). The second state is recoverable by
 * running the migration again with the old password, which is exactly what the
 * client offers, and the old envelope is kept until the marker exists — so there
 * is no point at which the entries cannot be opened.
 */
export async function markMigrated(kv: KeyKV, vaultId: string) {
    await kv.put(
        KEY_MIGRATION_KEY(vaultId),
        JSON.stringify({ vaultId, migratedAt: Date.now() }),
    );
}

export async function isMigrated(kv: KeyKV, vaultId: string) {
    const record = (await kv.get(KEY_MIGRATION_KEY(vaultId), "json")) as
        | { vaultId?: unknown }
        | null;
    return record?.vaultId === vaultId;
}

/** Sign-out: the wrapped key goes, so the next visit has nothing to open. */
export async function forgetVaultKey(kv: KeyKV) {
    await kv.delete(WRAP_KEY);
}
