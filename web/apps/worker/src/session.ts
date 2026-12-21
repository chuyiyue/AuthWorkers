import { base64, unbase64, utf8 } from "./password";

export const SESSION_SECONDS = 8 * 60 * 60;
export const SESSION_COOKIE = "__Host-auth_session";
export const sessionCookie = (value: string, age: number) =>
    `${SESSION_COOKIE}=${value}; Max-Age=${age}; Path=/; HttpOnly; Secure; SameSite=Lax`;

/**
 * The session generation, in KV under `auth:epoch`.
 *
 * A signed cookie cannot be un-issued, and a sign-out that only clears the
 * browser's copy leaves a replayed cookie valid for its remaining eight hours.
 * Every cookie therefore carries the epoch that was current when it was issued,
 * and sign-out bumps the stored one; a cookie minted before the bump no longer
 * matches and is refused.
 *
 * The epoch is read on every authenticated request, which is one small KV read
 * on top of the reads the vault route already does. When that read fails:
 *
 * - a cookie that carries an epoch is refused, because a revoked session is
 *   exactly what the reader is there to catch and the failure is better told as
 *   503 than as "please sign in";
 * - a cookie with no epoch predates this change and is let through until it
 *   expires, so a KV hiccup cannot sign out every browser that never had one.
 *
 * Sign-out itself fails closed: if the bump cannot be written, the sign-out
 * reports 503 and the cookie is not cleared, because answering "signed out"
 * while the old cookie still works would be a lie.
 */
export const SESSION_EPOCH_KEY = "auth:epoch";

export interface SessionKV {
    get(key: string, type: "json"): Promise<unknown>;
    put(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);
const urlBase64 = (bytes: Uint8Array) => base64(bytes)
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromUrlBase64 = (value: string) => unbase64(value.replaceAll("-", "+").replaceAll("_", "/"));
const signingKey = (secret: string) => crypto.subtle.importKey(
    "raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
);

/**
 * The current epoch, or `undefined` when KV could not answer. No record yet
 * means generation 0: a deployment that never signed out has nothing to store.
 */
export async function readEpoch(kv: SessionKV | undefined): Promise<number | null> {
    if (!kv) return 0;
    try {
        const value = (await kv.get(SESSION_EPOCH_KEY, "json")) as unknown;
        return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
            ? value
            : 0;
    } catch {
        return null;
    }
}

/**
 * Invalidates every cookie issued so far and returns the new generation, or
 * `undefined` when KV refused the write.
 */
export async function bumpEpoch(kv: SessionKV | undefined): Promise<number | undefined> {
    if (!kv) return 0;
    const current = await readEpoch(kv);
    if (current === null) return undefined;
    const next = current + 1;
    try {
        await kv.put(SESSION_EPOCH_KEY, JSON.stringify(next));
        return next;
    } catch {
        return undefined;
    }
}

/**
 * Mints a cookie. `epoch` is the stored generation when KV answers and
 * `undefined` when it does not: a login that cannot read the epoch still has to
 * succeed, so that cookie is minted in the pre-epoch shape and is only refused
 * by a sign-out performed after KV recovers.
 */
export async function issueSession(
    username: string,
    secret: string,
    epoch?: number,
) {
    const iat = nowSeconds();
    const payload = urlBase64(utf8.encode(JSON.stringify({
        sub: username,
        iat,
        exp: iat + SESSION_SECONDS,
        ...(epoch !== undefined && { epoch }),
    })));
    const signature = await crypto.subtle.sign("HMAC", await signingKey(secret), utf8.encode(payload));
    return `${payload}.${urlBase64(new Uint8Array(signature))}`;
}

/**
 * The session a request presents, or the reason it is refused.
 *
 * `revoked` is a correctly signed cookie whose epoch is behind the stored one;
 * `unavailable` is a cookie that carries an epoch while KV could not say which
 * epoch is current. They are separate answers because one is a 401 and the other
 * a 503.
 */
export type SessionResult =
    | { status: "valid"; username: string; expiresAt: string }
    | { status: "absent" | "invalid" }
    | { status: "revoked" }
    | { status: "unavailable" };

export async function checkSession(
    request: Request,
    username: string,
    secret: string,
    kv: SessionKV | undefined,
): Promise<SessionResult> {
    const token = request.headers.get("Cookie")?.split(";")
        .map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`))
        ?.slice(SESSION_COOKIE.length + 1);
    if (!token || !/^[\w-]{1,2048}\.[\w-]{43}$/.test(token)) return { status: "absent" };

    const [payload = "", signature = ""] = token.split(".");
    let epoch: unknown;
    let expiresAt: string;
    try {
        const bytes = fromUrlBase64(signature);
        if (urlBase64(bytes) !== signature || !await crypto.subtle.verify(
            "HMAC", await signingKey(secret), bytes, utf8.encode(payload),
        )) return { status: "invalid" };

        const { sub, iat, exp, epoch: claim } = JSON.parse(new TextDecoder().decode(fromUrlBase64(payload)));
        const now = nowSeconds();
        if (sub !== username || !Number.isSafeInteger(iat) || iat > now ||
            exp !== iat + SESSION_SECONDS || exp <= now) return { status: "invalid" };
        epoch = claim;
        expiresAt = new Date(exp * 1000).toISOString();
    } catch {
        return { status: "invalid" };
    }

    if (epoch === undefined) return { username, expiresAt, status: "valid" };
    const current = await readEpoch(kv);
    if (current === null) return { status: "unavailable" };
    if (typeof epoch !== "number" || !Number.isSafeInteger(epoch) || epoch < 0 || epoch !== current)
        return { status: "revoked" };
    return { username, expiresAt, status: "valid" };
}

export async function readSession(
    request: Request,
    username: string,
    secret: string,
    kv: SessionKV | undefined,
) {
    const result = await checkSession(request, username, secret, kv);
    return result.status === "valid"
        ? { username: result.username, expiresAt: result.expiresAt }
        : null;
}
