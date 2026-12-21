export const maxBackupFileBytes = 16 * 1024 * 1024;
export const maxPlaintextBytes = 12 * 1024 * 1024 - 1024;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

export const hasFields = (
    value: unknown,
    ...keys: string[]
): value is Record<string, unknown> =>
    isRecord(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key));

export const isIntegerIn = (
    value: unknown,
    min: number,
    max = Number.MAX_SAFE_INTEGER,
): value is number =>
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max;

export function isBase64(
    value: unknown,
    min: number,
    max = min,
): value is string {
    if (typeof value !== "string" || value.length > Math.ceil(max / 3) * 4)
        return false;
    try {
        const bytes = atob(value);
        return (
            bytes.length >= min && bytes.length <= max && btoa(bytes) === value
        );
    } catch {
        return false;
    }
}

export function parseBackupJSON(content: string): unknown {
    if (
        content.length > maxBackupFileBytes ||
        new TextEncoder().encode(content).length > maxBackupFileBytes
    ) {
        throw new Error("Backup exceeds the 16 MiB file limit");
    }
    try {
        return JSON.parse(content) as unknown;
    } catch {
        throw new Error("Backup contains invalid JSON");
    }
}

export function encodePayload(content: string): Uint8Array {
    if (content.length <= maxPlaintextBytes) {
        const bytes = new TextEncoder().encode(content);
        if (bytes.length <= maxPlaintextBytes) return bytes;
    }
    throw new Error("Backup payload exceeds the size limit");
}

export function decodeSalt(salt: string): Uint8Array {
    return Uint8Array.from(atob(salt), (byte) => byte.charCodeAt(0));
}

export function randomSalt(): string {
    return btoa(
        String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
    );
}
