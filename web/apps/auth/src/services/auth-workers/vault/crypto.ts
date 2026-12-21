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

const derive = (password: string, kdf: VaultEnvelope["kdf"]) =>
    deriveArgon2idKey(
        password,
        Uint8Array.from(atob(kdf.salt), (byte) => byte.charCodeAt(0)),
        kdf.opsLimit,
        kdf.memLimit,
    );

const freshKdf = () =>
    ({
        algorithm: "argon2id",
        salt: btoa(
            String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
        ),
        opsLimit: MIN_OPS,
        memLimit: MAX_MEMORY,
    }) as const;

export async function createVaultEnvelope(
    password: string,
): Promise<VaultEnvelope> {
    if (!password) throw new Error("Vault password is required");
    const vaultId = crypto.randomUUID();
    const kdf = freshKdf();
    const kek = await derive(password, kdf);
    const key = crypto.getRandomValues(new Uint8Array(32));
    try {
        const box = await sealXChaCha(key, envelopeAAD(vaultId), kek);
        return { version: SCHEMA_VERSION, vaultId, kdf, ...box };
    } finally {
        key.fill(0);
        kek.fill(0);
    }
}

export async function unwrapVaultKey(
    password: string,
    envelope: VaultEnvelope,
) {
    if (!isVaultEnvelope(envelope))
        throw new Error("Invalid or unsupported vault envelope");
    const kek = await derive(password, envelope.kdf);
    try {
        return await openXChaCha(envelope, envelopeAAD(envelope.vaultId), kek);
    } catch {
        throw new Error("Incorrect vault password or damaged vault envelope");
    } finally {
        kek.fill(0);
    }
}

/**
 * Re-wraps an already unwrapped data key under a new password.
 *
 * The key itself is unchanged, so every entry keeps its ciphertext and
 * revision; only the envelope's salt and sealed box move. The vault id and the
 * schema version stay, which is what the entry AAD and the stored data depend
 * on. The caller is expected to send the result with the vault id it read, so
 * the Worker can reject a rewrap that raced another change.
 */
export async function rewrapVaultEnvelope(
    password: string,
    envelope: VaultEnvelope,
    key: Uint8Array,
): Promise<VaultEnvelope> {
    if (!password) throw new Error("Vault password is required");
    if (!isVaultEnvelope(envelope))
        throw new Error("Invalid or unsupported vault envelope");
    if (key.length !== 32) throw new Error("Invalid vault key");
    const kdf = freshKdf();
    const kek = await derive(password, kdf);
    try {
        const box = await sealXChaCha(key, envelopeAAD(envelope.vaultId), kek);
        return {
            version: SCHEMA_VERSION,
            vaultId: envelope.vaultId,
            kdf,
            ...box,
        };
    } finally {
        kek.fill(0);
    }
}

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
