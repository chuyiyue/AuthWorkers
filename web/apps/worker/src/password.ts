import { timingSafeEqual } from "node:crypto";

export const PASSWORD_ITERATIONS = 24_000;
export const utf8 = new TextEncoder();
export const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
export const unbase64 = (value: string) =>
    Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

export function parsePasswordHash(value?: string) {
    const parts = value?.split("$");
    if (parts?.length !== 4 || parts[0] !== "pbkdf2-sha256" ||
        parts[1] !== String(PASSWORD_ITERATIONS)) return null;

    const salt = parts[2] ?? "";
    const hash = parts[3] ?? "";
    if (!/^[A-Za-z0-9+/]{22}==$/.test(salt) ||
        !/^[A-Za-z0-9+/]{43}=$/.test(hash)) return null;
    return { salt: unbase64(salt), hash: unbase64(hash) };
}

export async function derivePassword(password: string, salt: Uint8Array) {
    const key = await crypto.subtle.importKey("raw", utf8.encode(password), "PBKDF2", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({
        name: "PBKDF2", hash: "SHA-256", salt, iterations: PASSWORD_ITERATIONS,
    }, key, 256);
}

export async function verifyCredentials(
    username: string,
    password: string,
    expectedUsername: string,
    expected: NonNullable<ReturnType<typeof parsePasswordHash>>,
) {
    const [actualName, expectedName, actualHash] = await Promise.all([
        crypto.subtle.digest("SHA-256", utf8.encode(username)),
        crypto.subtle.digest("SHA-256", utf8.encode(expectedUsername)),
        derivePassword(password, expected.salt),
    ]);
    const usernameMatches = timingSafeEqual(new Uint8Array(actualName), new Uint8Array(expectedName));
    const passwordMatches = timingSafeEqual(new Uint8Array(actualHash), expected.hash);
    return usernameMatches && passwordMatches;
}
