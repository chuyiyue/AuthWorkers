import { decryptBlobBytes, encryptBlob } from "ente-base/crypto/libsodium";
import { deriveArgon2idKey } from "ente-base/crypto/xchacha";
import { otpLines } from "./plaintext";
import type {
    EnteEncryptedExport,
    ExportEntry,
    ExportFile,
    KdfParams,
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

function validateEnteExport(
    value: unknown,
): asserts value is EnteEncryptedExport {
    if (
        !hasFields(
            value,
            "version",
            "kdfParams",
            "encryptedData",
            "encryptionNonce",
        ) ||
        value.version !== 1 ||
        !isBase64(value.encryptionNonce, 24) ||
        !isBase64(value.encryptedData, 17, maxPlaintextBytes + 17) ||
        !hasFields(value.kdfParams, "memLimit", "opsLimit", "salt") ||
        !isBase64(value.kdfParams.salt, 16)
    ) {
        throw new Error("Invalid or unsupported Ente export envelope");
    }
    const { memLimit, opsLimit } = value.kdfParams;
    if (
        !isIntegerIn(memLimit, 8192, 256 * 2 ** 20) ||
        memLimit % 1024 ||
        !isIntegerIn(opsLimit, 1, 4096) ||
        memLimit * opsLimit > 4 * 2 ** 30
    ) {
        throw new Error("Ente export KDF parameters exceed browser limits");
    }
}

export function parseEnteEncryptedExport(content: string): EnteEncryptedExport {
    const value = parseBackupJSON(content);
    validateEnteExport(value);
    return value;
}

export function serializeEnteEncryptedExport(
    envelope: EnteEncryptedExport,
): string {
    validateEnteExport(envelope);
    return JSON.stringify(envelope);
}

const deriveKey = (password: string, kdf: KdfParams) =>
    deriveArgon2idKey(
        password,
        decodeSalt(kdf.salt),
        kdf.opsLimit,
        kdf.memLimit,
    );

export async function createEnteEncryptedExport(
    entries: readonly ExportEntry[],
    password: string,
    now = new Date(),
): Promise<ExportFile> {
    if (!password.length) throw new Error("Enter an export password");
    const timestamp = now.toISOString();
    // Same starting cost as Ente's sensitive derivation.
    const kdfParams = {
        memLimit: 256 * 2 ** 20,
        opsLimit: 16,
        salt: randomSalt(),
    };
    const bytes = encodePayload(otpLines(entries, true));
    let key: Uint8Array | undefined;
    try {
        key = await deriveKey(password, kdfParams);
        const { encryptedData, decryptionHeader } = await encryptBlob(
            bytes,
            key,
        );
        return {
            filename: `ente-auth-codes-encrypted-${timestamp.replaceAll(":", "-")}.json`,
            mimeType: "application/json",
            content: serializeEnteEncryptedExport({
                version: 1,
                kdfParams,
                encryptedData,
                encryptionNonce: decryptionHeader,
            }),
        };
    } finally {
        key?.fill(0);
        bytes.fill(0);
    }
}

export async function decryptEnteEncryptedExport(
    content: string,
    password: string,
): Promise<string> {
    const { kdfParams, encryptedData, encryptionNonce } =
        parseEnteEncryptedExport(content);
    const key = await deriveKey(password, kdfParams);
    let bytes: Uint8Array | undefined;
    try {
        bytes = await decryptBlobBytes(
            { encryptedData, decryptionHeader: encryptionNonce },
            key,
        );
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        throw new Error("Incorrect export password or damaged Ente export");
    } finally {
        key.fill(0);
        bytes?.fill(0);
    }
}
