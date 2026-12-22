/**
 * The fixture's stand-in for the Worker's wrapped-key record.
 *
 * The record and its sealing live in `web/apps/worker/src/vault-key.ts`, and
 * that module imports the Worker's `password.ts` helpers, so it cannot be
 * loaded here as-is. Rather than mock the cryptography, this file repeats the
 * construction with the same primitives — HMAC-SHA256 expand of the secret,
 * AES-256-GCM over the key, the vault id as AAD — so the fixture refuses and
 * accepts exactly what the Worker would.
 */
export const WRAP_FORMAT = 1;

const WRAP_LABEL = "auth-workers:vault-key-wrap:v1";
const AAD_LABEL = "auth-workers:vault-key-aad";

export interface WrappedVaultKey {
    format: number;
    vaultId: string;
    ciphertext: string;
    nonce: string;
    wrappedAt: number;
}

const utf8 = new TextEncoder();

const bufferSource = (bytes: Uint8Array) =>
    bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

const unbase64 = (value: string) =>
    Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

async function wrappingKey(secret: string) {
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
    if (key.length !== 32) throw new Error("Invalid vault key length");
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
        await crypto.subtle.encrypt(
            { name: "AES-GCM", iv: nonce, additionalData: aad(vaultId) },
            await wrappingKey(secret),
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
                await wrappingKey(secret),
                bufferSource(unbase64(record.ciphertext)),
            ),
        );
        return bytes.length === 32 ? bytes : undefined;
    } catch {
        return undefined;
    }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const isBase64 = (value: unknown, bytes: number) => {
    if (typeof value !== "string" || value.length !== Math.ceil(bytes / 3) * 4)
        return false;
    try {
        return unbase64(value).length === bytes;
    } catch {
        return false;
    }
};

/** Exact shape only, like the Worker: an extra field means damage. */
export function isWrappedVaultKey(value: unknown): value is WrappedVaultKey {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    const record = value as Record<string, unknown>;
    return (
        Object.keys(record).sort().join(",") ===
            "ciphertext,format,nonce,vaultId,wrappedAt" &&
        record.format === WRAP_FORMAT &&
        typeof record.vaultId === "string" &&
        UUID.test(record.vaultId) &&
        isBase64(record.ciphertext, 32 + 16) &&
        isBase64(record.nonce, 12) &&
        typeof record.wrappedAt === "number" &&
        Number.isSafeInteger(record.wrappedAt) &&
        record.wrappedAt > 0
    );
}
