import {
    deriveArgon2idKey,
    openXChaCha,
    sealXChaCha,
} from "ente-base/crypto/xchacha";
import type {
    BackupEnvelope,
    BackupPayload,
    ExportEntry,
    ExportFile,
} from "./types";
import {
    decodeSalt,
    encodePayload,
    hasFields,
    isBase64,
    isIntegerIn,
    maxPlaintextBytes,
    parseBackupJSON,
    randomSalt,
} from "./validation";

export { maxBackupFileBytes } from "./validation";

const format = "auth-workers-backup";
const version = 1;

// Fixed field order gives the same authenticated bytes after JSON reformatting.
function aad(kdf: BackupEnvelope["kdf"]): string {
    return JSON.stringify([
        format,
        version,
        kdf.algorithm,
        kdf.opsLimit,
        kdf.memLimit,
        kdf.salt,
        "xchacha20-poly1305-ietf",
    ]);
}

function validateEnvelope(value: unknown): asserts value is BackupEnvelope {
    if (
        !hasFields(value, "format", "version", "kdf", "cipher", "ciphertext") ||
        value.format !== format ||
        value.version !== version ||
        !hasFields(value.cipher, "algorithm", "nonce") ||
        value.cipher.algorithm !== "xchacha20-poly1305-ietf" ||
        !isBase64(value.cipher.nonce, 24) ||
        !isBase64(value.ciphertext, 16, maxPlaintextBytes + 16) ||
        !hasFields(value.kdf, "algorithm", "opsLimit", "memLimit", "salt") ||
        value.kdf.algorithm !== "argon2id" ||
        !isBase64(value.kdf.salt, 16)
    ) {
        throw new Error("Invalid or unsupported Auth Workers backup envelope");
    }
    if (
        !isIntegerIn(value.kdf.opsLimit, 2, 4) ||
        !isIntegerIn(value.kdf.memLimit, 32 * 2 ** 20, 64 * 2 ** 20) ||
        value.kdf.memLimit % 1024 !== 0
    ) {
        throw new Error("Backup KDF parameters exceed supported bounds");
    }
}

export async function createBackup(
    entries: readonly ExportEntry[],
    password: string,
    now = new Date(),
): Promise<ExportFile> {
    if (!password.length) throw new Error("Enter a backup password");
    const exportedAt = now.toISOString();
    const kdf = {
        algorithm: "argon2id",
        opsLimit: 3,
        memLimit: 64 * 2 ** 20,
        salt: randomSalt(),
    } as const;
    const bytes = encodePayload(
        JSON.stringify({ schemaVersion: 1, exportedAt, entries }),
    );
    let key: Uint8Array | undefined;
    try {
        key = await deriveArgon2idKey(
            password,
            decodeSalt(kdf.salt),
            kdf.opsLimit,
            kdf.memLimit,
        );
        const { ciphertext, nonce } = await sealXChaCha(bytes, aad(kdf), key);
        const envelope: BackupEnvelope = {
            format,
            version,
            kdf,
            cipher: { algorithm: "xchacha20-poly1305-ietf", nonce },
            ciphertext,
        };
        return {
            content: JSON.stringify(envelope),
            filename: `auth-workers-${exportedAt.replaceAll(":", "-")}.authbackup`,
            mimeType: "application/json",
        };
    } finally {
        bytes.fill(0);
        key?.fill(0);
    }
}

export async function decryptBackup(
    content: string,
    password: string,
): Promise<BackupPayload> {
    const envelope = parseBackupJSON(content);
    validateEnvelope(envelope);
    const {
        kdf,
        cipher: { nonce },
        ciphertext,
    } = envelope;
    const key = await deriveArgon2idKey(
        password,
        decodeSalt(kdf.salt),
        kdf.opsLimit,
        kdf.memLimit,
    );
    let bytes: Uint8Array;
    try {
        bytes = await openXChaCha({ nonce, ciphertext }, aad(kdf), key);
    } catch {
        throw new Error("Incorrect backup password or damaged backup");
    } finally {
        key.fill(0);
    }
    try {
        const payload: unknown = JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
        if (
            hasFields(payload, "schemaVersion", "exportedAt", "entries") &&
            payload.schemaVersion === 1 &&
            typeof payload.exportedAt === "string" &&
            Number.isFinite(Date.parse(payload.exportedAt)) &&
            Array.isArray(payload.entries)
        ) {
            return {
                schemaVersion: 1,
                exportedAt: payload.exportedAt,
                entries: payload.entries,
            };
        }
    } catch {
        // Keep parser details private, as they can quote the decrypted file.
    } finally {
        bytes.fill(0);
    }
    throw new Error("Invalid or unsupported Auth Workers backup payload");
}
