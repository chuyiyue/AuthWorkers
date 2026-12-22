import {
    deriveArgon2idKey,
    openXChaCha,
    sealXChaCha,
} from "ente-base/crypto/xchacha";
import {
    isVaultEnvelope,
    LOCAL_SOURCE_ID,
    MAX_MEMORY,
    MIN_OPS,
    SCHEMA_VERSION,
    type EncryptedEntry,
    type VaultEntry,
    type VaultEnvelope,
} from "./types";

const envelopeAAD = (vaultId: string) =>
    JSON.stringify(["auth-workers:vault-key", vaultId, SCHEMA_VERSION]);

const entryAAD = (vaultId: string, id: string, revision: number) =>
    JSON.stringify([
        "auth-workers:vault-entry",
        vaultId,
        id,
        revision,
        SCHEMA_VERSION,
    ]);

/**
 * Fixed-shape kdf parameters for a stored envelope.
 *
 * Nothing derives a key from them after the vault password was removed; the
 * field stays because the record shape is shared with envelopes written before
 * that change, and a validator that accepted one shape would have to accept
 * both.
 */
const freshKdf = () =>
    ({
        algorithm: "argon2id",
        salt: btoa(
            String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
        ),
        opsLimit: MIN_OPS,
        memLimit: MAX_MEMORY,
    }) as const;

/**
 * Opens a vault created before the vault password was removed.
 *
 * This is the only place Argon2id is still used, and only for the one-time
 * migration: the old envelope is sealed under the vault password, so the old
 * password is the only thing that can open it. The derivation and the
 * parameters are exactly what that version wrote, so the same entropy cost
 * still stands between a leaked envelope and a guessed password.
 *
 * @returns the master key, or `undefined` when the password is wrong.
 */
export async function unwrapLegacyEnvelope(
    password: string,
    envelope: VaultEnvelope,
): Promise<Uint8Array | undefined> {
    if (!isVaultEnvelope(envelope))
        throw new Error("Invalid or unsupported vault envelope");
    const kek = await deriveArgon2idKey(
        password,
        Uint8Array.from(atob(envelope.kdf.salt), (byte) => byte.charCodeAt(0)),
        envelope.kdf.opsLimit,
        envelope.kdf.memLimit,
    );
    try {
        return await openXChaCha(envelope, envelopeAAD(envelope.vaultId), kek);
    } catch {
        return undefined;
    } finally {
        kek.fill(0);
    }
}

/**
 * A new vault's envelope: the master key sealed under a random wrapping key.
 *
 * The wrapping key is generated, used once and dropped. Nothing the user knows
 * opens this record, which is the point — the entries are opened by the master
 * key the session hands over, and the envelope exists only so a KV dump on its
 * own yields nothing.
 */
export async function createVaultEnvelope(key: Uint8Array) {
    if (key.length !== 32) throw new Error("Invalid vault key");
    const vaultId = crypto.randomUUID();
    const wrapKey = crypto.getRandomValues(new Uint8Array(32));
    try {
        const box = await sealXChaCha(
            key,
            envelopeAAD(vaultId),
            wrapKey,
        );
        return {
            version: SCHEMA_VERSION,
            vaultId,
            kdf: freshKdf(),
            ...box,
        } as VaultEnvelope;
    } finally {
        wrapKey.fill(0);
    }
}

/**
 * Replaces a migrated vault's old password wrap.
 *
 * The vault id and the master key stay; only the seal changes, so every entry
 * keeps its ciphertext and revision. The caller sends the result with the vault
 * id it read, and the Worker refuses it if the vault moved on meanwhile.
 */
export async function sealVaultEnvelope(
    envelope: VaultEnvelope,
    key: Uint8Array,
): Promise<VaultEnvelope> {
    if (!isVaultEnvelope(envelope))
        throw new Error("Invalid or unsupported vault envelope");
    if (key.length !== 32) throw new Error("Invalid vault key");
    const wrapKey = crypto.getRandomValues(new Uint8Array(32));
    try {
        const box = await sealXChaCha(
            key,
            envelopeAAD(envelope.vaultId),
            wrapKey,
        );
        return {
            version: SCHEMA_VERSION,
            vaultId: envelope.vaultId,
            kdf: freshKdf(),
            ...box,
        };
    } finally {
        wrapKey.fill(0);
    }
}

export const newVaultKey = () => crypto.getRandomValues(new Uint8Array(32));

export async function encryptEntry(
    entry: VaultEntry,
    vaultId: string,
    revision: number,
    key: Uint8Array,
) {
    const bytes = new TextEncoder().encode(JSON.stringify(entry));
    try {
        return await sealXChaCha(
            bytes,
            entryAAD(vaultId, entry.id, revision),
            key,
        );
    } finally {
        bytes.fill(0);
    }
}

export async function decryptEntry(
    entry: EncryptedEntry,
    vaultId: string,
    key: Uint8Array,
): Promise<VaultEntry> {
    try {
        const bytes = await openXChaCha(
            entry,
            entryAAD(vaultId, entry.id, entry.revision),
            key,
        );
        try {
            const decoded = JSON.parse(
                new TextDecoder("utf-8", { fatal: true }).decode(bytes),
            ) as Omit<
                VaultEntry,
                "syncWithEnte" | "syncState" | "origin" | "sourceId"
            > &
                Partial<
                    Pick<
                        VaultEntry,
                        "syncWithEnte" | "syncState" | "origin" | "sourceId"
                    >
                >;
            if (decoded.id !== entry.id) throw new Error("Entry ID mismatch");
            const syncWithEnte = decoded.syncWithEnte ?? true;
            // Entries written before multi-target sync existed carry only
            // `syncTargetSourceId`; that single target becomes the list.
            const syncTargetSourceIds = decoded.syncTargetSourceIds ?? (
                syncWithEnte && decoded.syncTargetSourceId
                    ? [decoded.syncTargetSourceId]
                    : []
            );
            return {
                ...decoded,
                sourceId: decoded.sourceId ?? LOCAL_SOURCE_ID,
                syncWithEnte,
                syncTargetSourceIds,
                syncState:
                    decoded.syncState ??
                    (syncWithEnte ? "pending" : "local-only"),
                origin: decoded.origin ?? "kv",
            };
        } finally {
            bytes.fill(0);
        }
    } catch {
        throw new Error("Vault entry failed authentication or is damaged");
    }
}
