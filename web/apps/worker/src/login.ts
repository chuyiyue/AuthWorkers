import { verifyCredentials } from "./password";
import { failure, success } from "./response";
import { issueSession, SESSION_SECONDS, sessionCookie } from "./session";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_ADDRESSES = 4096;
const MAX_BODY_BYTES = 4096;

export const unauthorized = () => failure("UNAUTHORIZED", "Authentication required or invalid credentials");

/**
 * Whether a write request comes from this origin.
 *
 * `Origin` is the whole check for the cookie: it is what the browser sends on a
 * cross-site form post as well, so a same-origin `Origin` plus a matching `Host`
 * is the CSRF boundary.
 *
 * `Sec-Fetch-Site` is added on top when the browser sends it, which every
 * current browser does: `same-origin` and `none` pass, meaning our own pages and
 * a request with no initiating site (a typed URL, a bookmark, an extension
 * shell). A client that does not set the header at all — curl, a test, an older
 * browser — is judged by `Origin` alone, so nothing that works today breaks. The
 * header can only ever tighten the check, never loosen it.
 */
export function sameOrigin(request: Request) {
    const url = new URL(request.url);
    const host = request.headers.get("Host");
    if (request.headers.get("Origin") !== url.origin || (host && host !== url.host))
        return false;
    const site = request.headers.get("Sec-Fetch-Site");
    return site === null || site === "same-origin" || site === "none";
}

async function credentials(request: Request) {
    const reader = request.body?.getReader();
    if (!reader) return null;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    let size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX_BODY_BYTES) {
                void reader.cancel().catch(() => undefined);
                return null;
            }
            text += decoder.decode(value, { stream: true });
        }
        const body = JSON.parse(text + decoder.decode());
        if (typeof body?.username === "string" && typeof body.password === "string" &&
            body.username.length <= 128 && body.password.length <= 1024) return body as {
            username: string;
            password: string;
        };
    } catch {
        return null;
    }
    return null;
}

/**
 * What a successful login hands back: the response, and the password that was
 * just checked so `app.ts` can file the account record without reading the body
 * a second time — the body is a stream that `login` has already consumed, and a
 * clone of it is not available at that point.
 */
export interface LoginResult {
    response: Response;
    password?: string;
}

export function createLogin() {
    const attempts = new Map<string, { count: number; until: number }>();

    return async (
        request: Request,
        username: string,
        hash: Parameters<typeof verifyCredentials>[3],
        secret: string,
        epoch?: number,
    ): Promise<LoginResult> => {
        const body = await credentials(request);
        const now = Date.now();
        const ip = request.cf ? request.headers.get("CF-Connecting-IP") ?? "" : "";
        // Fixed windows inserted in expiry order. Live entries are never evicted.
        for (const [address, entry] of attempts) {
            if (entry.until > now) break;
            attempts.delete(address);
        }
        let entry = attempts.get(ip);
        if (!entry && attempts.size < MAX_ADDRESSES) {
            entry = { count: 0, until: now + WINDOW_MS };
            attempts.set(ip, entry);
        }
        if (!entry || entry.count >= MAX_ATTEMPTS) {
            const until = entry?.until ?? attempts.values().next().value?.until ?? now + WINDOW_MS;
            return {
                response: Response.json(failure("RATE_LIMITED", "Too many login attempts"), {
                    status: 429, headers: { "Retry-After": String(Math.ceil((until - now) / 1000)) },
                }),
            };
        }

        // Reserve capacity before yielding to the password check.
        entry.count++;
        if (!body || !await verifyCredentials(body.username, body.password, username, hash)) {
            return { response: Response.json(unauthorized(), { status: 401 }) };
        }
        entry.count--;
        const token = await issueSession(username, secret, epoch);
        return {
            response: Response.json(success({ username }), {
                headers: { "Set-Cookie": sessionCookie(token, SESSION_SECONDS) },
            }),
            password: body.password,
        };
    };
}
