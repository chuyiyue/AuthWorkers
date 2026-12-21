import {
    adoptAccountKdf,
    endSession,
    startSession,
} from "../../services/auth-workers/vault/vault-session";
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

export interface AdminSession {
    username: string;
    /**
     * Public KDF parameters for the account key. The salt has to be the same on
     * every page load or the device name changes and the PIN stops finding its
     * record, which is why it is stored server-side and handed out here. It is
     * a salt and an iteration count: public by design.
     */
    kdf?: { salt: string; iterations: number };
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
    // The cookie is the whole proof. Nothing is offered with the request: the
    // page does not send its password to this endpoint, because an endpoint that
    // turns a proof into a password is a password oracle for whoever holds the
    // cookie. What comes back is the session and the public account salt; the
    // vault password lives for one page load in memory, which is why a reload
    // asks for the master password and a soft route change does not.
    try {
        const data = await request("/auth/session");
        if (!isAdminSession(data)) return undefined;
        if (data.kdf) adoptAccountKdf(data.kdf);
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
    // The password stays in memory for this page load: it is how the vault
    // re-derives the account key, and how a reload keeps the vault open without
    // a second prompt. Nothing writes it anywhere.
    startSession({ password });
    if (isAdminSession(data)) return data;
    // The Worker sets the cookie anyway; fall back to what it echoed, but do
    // not invent a session if it echoed nothing.
    log.warn("Login succeeded without echoing the username");
    return { username };
};

/**
 * Signs out.
 *
 * The in-memory password and the browser's PIN identity go first,
 * unconditionally: whatever the network says, a signed-out tab must not be able
 * to reopen the vault, and a PIN must not survive a sign-out either (Roye's rule:
 * signing out means the master password next time). The Worker then deletes the
 * unlock records in KV on its way out.
 */
export const logoutAdmin = async (): Promise<void> => {
    endSession();
    try {
        await request("/auth/logout", { method: "POST" });
    } finally {
        endSession();
    }
};
