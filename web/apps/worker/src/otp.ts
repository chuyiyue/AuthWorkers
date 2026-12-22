/**
 * OTP generation inside the Worker, for MCP `get_code`.
 *
 * The browser already generates codes with `otpauth` and its Steam variant
 * (`apps/auth/src/services/steam.ts`); this repeats the same rules on the
 * Worker's own primitives so an MCP call does not have to ship that library.
 * The validation is deliberately identical to
 * `services/auth-workers/vault/otp.ts` — digits 6/8, Steam fixed at 5 digits /
 * 30 s / SHA1, period >= 1, HOTP counter >= 0 — so an entry that the vault
 * screen refuses is refused here too, and an entry it accepts yields the same
 * code for the same instant.
 *
 * RFC 4226 (HOTP) and RFC 6238 (TOTP) vectors are in `tests/otp.test.ts`, plus
 * a cross-check of the Steam alphabet against the app's own implementation.
 */

/** RFC 4648 base32, the alphabet every authenticator URI uses. */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Steam's 26-character alphabet (no 0/1/O/I/L/S/U/Z and friends). */
const STEAM_ALPHABET = "23456789BCDFGHJKMNPQRTVWXY";

export type OtpAlgorithm = "SHA1" | "SHA256" | "SHA512";

export interface OtpFields {
    type: "totp" | "hotp" | "steam";
    secret: string;
    digits: number;
    period: number;
    algorithm: OtpAlgorithm;
    counter?: number;
}

/** What `generateCode` answers; `nextCounter` only exists for HOTP. */
export interface GeneratedCode {
    code: string;
    nextCode?: string;
    secondsRemaining?: number;
    counter?: number;
}

const HASHES: Record<OtpAlgorithm, string> = {
    SHA1: "SHA-1",
    SHA256: "SHA-256",
    SHA512: "SHA-512",
};

/**
 * Decodes a base32 secret, or `undefined` when it is not one.
 *
 * Padding is optional and case is ignored, as every authenticator accepts;
 * anything outside the alphabet, or a body that decodes to nothing, is refused
 * rather than guessed at.
 */
export function decodeBase32(input: string): Uint8Array | undefined {
    const compact = input.replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase();
    if (!compact.length || !/^[A-Z2-7]+$/.test(compact)) return undefined;
    const bytes = new Uint8Array(Math.floor((compact.length * 5) / 8));
    let bits = 0;
    let value = 0;
    let offset = 0;
    for (const char of compact) {
        const index = BASE32.indexOf(char);
        if (index < 0) return undefined;
        value = (value << 5) | index;
        bits += 5;
        if (bits >= 8) {
            bits -= 8;
            bytes[offset++] = (value >>> bits) & 0xff;
        }
    }
    return offset === bytes.length && offset > 0 ? bytes : undefined;
}

/** Whether these fields describe a code this Worker will generate. */
export function isSupportedOtp(otp: OtpFields): boolean {
    if (!["totp", "hotp", "steam"].includes(otp.type)) return false;
    if (!(otp.algorithm in HASHES)) return false;
    if (!Number.isSafeInteger(otp.period) || otp.period < 1) return false;
    if (otp.type === "steam") {
        if (otp.digits !== 5 || otp.period !== 30 || otp.algorithm !== "SHA1")
            return false;
    } else if (otp.digits !== 6 && otp.digits !== 8) {
        return false;
    }
    if (
        otp.type === "hotp" &&
        (!Number.isSafeInteger(otp.counter) || otp.counter! < 0)
    )
        return false;
    return decodeBase32(otp.secret) !== undefined;
}

/** RFC 4226 §5.3: the 8-byte big-endian counter HMAC'd with the secret. */
const counterBytes = (counter: number) => {
    const bytes = new Uint8Array(8);
    let value = counter;
    for (let i = 7; i >= 0; i--) {
        bytes[i] = value & 0xff;
        value = Math.floor(value / 256);
    }
    return bytes;
};

/** RFC 4226 §5.4 dynamic truncation, as a 31-bit integer. */
async function truncatedHash(
    secret: Uint8Array,
    counter: number,
    algorithm: OtpAlgorithm,
) {
    const key = await crypto.subtle.importKey(
        "raw",
        secret,
        { name: "HMAC", hash: HASHES[algorithm] },
        false,
        ["sign"],
    );
    const digest = new Uint8Array(
        await crypto.subtle.sign("HMAC", key, counterBytes(counter)),
    );
    const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
    return (
        (((digest[offset] ?? 0) & 0x7f) << 24) |
        (((digest[offset + 1] ?? 0) & 0xff) << 16) |
        (((digest[offset + 2] ?? 0) & 0xff) << 8) |
        ((digest[offset + 3] ?? 0) & 0xff)
    ) >>> 0;
}

const decimalCode = (value: number, digits: number) =>
    String(value % 10 ** digits).padStart(digits, "0");

/** Steam: the same 31-bit integer, mapped into its alphabet five times over. */
const steamCode = (value: number) => {
    let rest = value;
    let code = "";
    for (let i = 0; i < 5; i++) {
        code += STEAM_ALPHABET[rest % STEAM_ALPHABET.length];
        rest = Math.trunc(rest / STEAM_ALPHABET.length);
    }
    return code;
};

/**
 * The code (and where it makes sense, the next one) at `timestamp` in ms.
 *
 * HOTP never advances the counter it reads: `counter` is echoed back and
 * `nextCode` is the preview for `counter + 1`, so a caller cannot walk a
 * counter-based entry forward by asking for codes.
 */
export async function generateCode(
    otp: OtpFields,
    timestamp = Date.now(),
): Promise<GeneratedCode> {
    if (!isSupportedOtp(otp)) throw new Error("Unsupported OTP entry");
    const secret = decodeBase32(otp.secret)!;
    try {
        if (otp.type === "hotp") {
            const counter = otp.counter!;
            return {
                code: decimalCode(
                    await truncatedHash(secret, counter, otp.algorithm),
                    otp.digits,
                ),
                nextCode: decimalCode(
                    await truncatedHash(secret, counter + 1, otp.algorithm),
                    otp.digits,
                ),
                counter,
            };
        }
        const step = Math.floor(timestamp / 1000 / otp.period);
        const secondsRemaining = otp.period - (Math.floor(timestamp / 1000) % otp.period);
        if (otp.type === "steam")
            return {
                code: steamCode(await truncatedHash(secret, step, "SHA1")),
                nextCode: steamCode(
                    await truncatedHash(secret, step + 1, "SHA1"),
                ),
                secondsRemaining,
            };
        return {
            code: decimalCode(
                await truncatedHash(secret, step, otp.algorithm),
                otp.digits,
            ),
            nextCode: decimalCode(
                await truncatedHash(secret, step + 1, otp.algorithm),
                otp.digits,
            ),
            secondsRemaining,
        };
    } finally {
        // The decoded secret is the one plaintext this function touches; it does
        // not outlive the call.
        secret.fill(0);
    }
}
