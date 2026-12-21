import { base64, unbase64, utf8 } from "./password";

export const SESSION_SECONDS = 8 * 60 * 60;
export const SESSION_COOKIE = "__Host-auth_session";
export const sessionCookie = (value: string, age: number) =>
    `${SESSION_COOKIE}=${value}; Max-Age=${age}; Path=/; HttpOnly; Secure; SameSite=Lax`;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const urlBase64 = (bytes: Uint8Array) => base64(bytes)
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromUrlBase64 = (value: string) => unbase64(value.replaceAll("-", "+").replaceAll("_", "/"));
const signingKey = (secret: string) => crypto.subtle.importKey(
    "raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
);

export async function issueSession(username: string, secret: string) {
    const iat = nowSeconds();
    const payload = urlBase64(utf8.encode(JSON.stringify({
        sub: username, iat, exp: iat + SESSION_SECONDS,
    })));
    const signature = await crypto.subtle.sign("HMAC", await signingKey(secret), utf8.encode(payload));
    return `${payload}.${urlBase64(new Uint8Array(signature))}`;
}

export async function readSession(request: Request, username: string, secret: string) {
    const token = request.headers.get("Cookie")?.split(";")
        .map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`))
        ?.slice(SESSION_COOKIE.length + 1);
    if (!token || !/^[\w-]{1,2048}\.[\w-]{43}$/.test(token)) return null;

    const [payload = "", signature = ""] = token.split(".");
    try {
        const bytes = fromUrlBase64(signature);
        if (urlBase64(bytes) !== signature || !await crypto.subtle.verify(
            "HMAC", await signingKey(secret), bytes, utf8.encode(payload),
        )) return null;

        const { sub, iat, exp } = JSON.parse(new TextDecoder().decode(fromUrlBase64(payload)));
        const now = nowSeconds();
        if (sub !== username || !Number.isSafeInteger(iat) || iat > now ||
            exp !== iat + SESSION_SECONDS || exp <= now) return null;
        return { username, expiresAt: new Date(exp * 1000).toISOString() };
    } catch {
        return null;
    }
}
