import { verifyCredentials } from "./password";
import { failure, success } from "./response";
import { issueSession, SESSION_SECONDS, sessionCookie } from "./session";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_ADDRESSES = 4096;
const MAX_BODY_BYTES = 4096;

export const unauthorized = () => failure("UNAUTHORIZED", "Authentication required or invalid credentials");

export function sameOrigin(request: Request) {
    const url = new URL(request.url);
    const host = request.headers.get("Host");
    return request.headers.get("Origin") === url.origin && (!host || host === url.host);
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

export function createLogin() {
    const attempts = new Map<string, { count: number; until: number }>();

    return async (
        request: Request,
        username: string,
        hash: Parameters<typeof verifyCredentials>[3],
        secret: string,
    ) => {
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
            return Response.json(failure("RATE_LIMITED", "Too many login attempts"), {
                status: 429, headers: { "Retry-After": String(Math.ceil((until - now) / 1000)) },
            });
        }

        // Reserve capacity before yielding to the password check.
        entry.count++;
        if (!body || !await verifyCredentials(body.username, body.password, username, hash)) {
            return Response.json(unauthorized(), { status: 401 });
        }
        entry.count--;
        const token = await issueSession(username, secret);
        return Response.json(success({ username }), {
            headers: { "Set-Cookie": sessionCookie(token, SESSION_SECONDS) },
        });
    };
}
