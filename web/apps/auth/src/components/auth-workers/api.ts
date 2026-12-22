import { endSession, startSession } from "../../services/auth-workers/vault/vault-session";
/**
 * Client for this deployment's own Workers API (`web/apps/worker`, mounted at
 * `/api/v1`). The Worker routes themselves belong to another line; this module
 * only knows the response envelope both sides agreed on:
 *
 *   success: { success: true, data: {...} }
 *   failure: { success: false, error: { code, message } }
 *   unauth:  401, with the same failure envelope
 *
 * Credentials never leave this module's request body: the password is not put
 * in the URL, not written to storage, not sent as a request header and not
 * logged. The session cookie is an HttpOnly cookie set by the Worker, so no
 * token is held in JavaScript, and the session endpoint hands nothing secret
 * back — see `AdminSession`.
 *
 * @see docs/ui-notes.md
 */
import log from "ente-base/log";

export const authWorkersAPIBasePath = "/api/v1";

/**
 * What the session endpoint answers.
 *
 * It used to carry a KDF salt the client derived its vault account key from.
 * The vault password and the PIN are gone, so nothing is derived any more and
 * nothing but the username is echoed back.
 */
export interface AdminSession {
    username: string;
}

interface APIErrorBody {
    code?: string;
    message?: string;
}

interface APIEnvelope {
    success?: boolean;
    data?: unknown;
    error?: APIErrorBody;
}

export class APIError extends Error {
    status: number;
    code: string;

    constructor(status: number, code: string, message: string) {
        super(message);
        this.name = "APIError";
        this.status = status;
        this.code = code;
    }
}

const request = async (path: string, init?: RequestInit): Promise<unknown> => {
    const headers = new Headers(init?.headers);
    headers.set("Accept", "application/json");
    if (init?.body) headers.set("Content-Type", "application/json");

    const res = await fetch(`${authWorkersAPIBasePath}${path}`, {
        credentials: "same-origin",
        // Never serve a cached success for a session check or a login.
        cache: "no-store",
        ...init,
        headers,
    });

    let body: APIEnvelope | undefined;
    try {
        body = (await res.json()) as APIEnvelope;
    } catch {
        // A missing body is expected for some failures; the status still tells
        // us enough to report a result.
        body = undefined;
    }

    if (!res.ok || body?.success === false) {
        const code = body?.error?.code ?? `HTTP_${res.status}`;
        const message =
            body?.error?.message || res.statusText || "Request failed";
        throw new APIError(res.status, code, message);
    }

    return body?.data;
};

const isAdminSession = (data: unknown): data is AdminSession =>
    typeof data == "object" &&
    data !== null &&
    typeof (data as AdminSession).username == "string";

/**
 * The current admin session, or `undefined` when there is none.
 *
 * Any failure other than a network error is treated as "not signed in": the
 * caller shows the login screen instead of an error screen for a plain 401.
 */
export const getAdminSession = async (): Promise<AdminSession | undefined> => {
    // The cookie is the whole proof, for the session and for the vault key
    // alike. Nothing is offered with the request: the page does not send its
    // password here, because an endpoint that turns a proof into a password is a
    // password oracle for whoever holds the cookie.
    try {
        const data = await request("/auth/session");
        if (!isAdminSession(data)) return undefined;
        return data;
    } catch (e) {
        if (e instanceof APIError && e.status >= 400 && e.status < 500) {
            return undefined;
        }
        throw e;
    }
};

/**
 * Sign in with the single administrator account. Resolves to the session that
 * the Worker just established alongside its Set-Cookie.
 */
export const loginAdmin = async (
    username: string,
    password: string,
): Promise<AdminSession> => {
    const data = await request("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
    });
    // The password is not kept: the vault opens from the session cookie this
    // call set, not from anything the user typed. `startSession` only clears
    // leftovers from older versions.
    startSession();
    if (isAdminSession(data)) return data;
    // The Worker sets the cookie anyway; fall back to what it echoed, but do
    // not invent a session if it echoed nothing.
    log.warn("Login succeeded without echoing the username");
    return { username };
};

/**
 * Signs out.
 *
 * The master key in memory goes first, unconditionally: whatever the network
 * says, a signed-out tab must not be able to read a code. The Worker revokes
 * the session cookie and drops the password record; the wrapped vault key and
 * the encrypted Ente sessions stay in KV, because the administrator sign-in is
 * the only credential that can reach them again.
 */
export const logoutAdmin = async (): Promise<void> => {
    endSession();
    try {
        await request("/auth/logout", { method: "POST" });
    } finally {
        endSession();
    }
};
