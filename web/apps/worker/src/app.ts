import {
    createVaultHandler,
    type VaultKV,
    type VaultKeySecrets,
} from "./vault";
import { resolveIssuerIcon } from "./icons";
import { Hono } from "hono";
import { createLogin, sameOrigin, unauthorized } from "./login";
import { PASSWORD_ITERATIONS, base64, parsePasswordHash } from "./password";
import { checkSession, readEpoch, bumpEpoch, sessionCookie } from "./session";
import { forgetPassword, readAccount, rememberPassword } from "./auth-session";
import { snapshotCapabilities } from "./capabilities";
import { createMcpAdminHandler } from "./mcp-admin";
import { createMcpHandler } from "./mcp";
import { MCP_PATH } from "./mcp-store";
import {
    API_VERSION,
    HTML_SECURITY_HEADERS,
    SECURITY_HEADERS,
    SERVICE_NAME,
    failure,
    success,
} from "./response";

export interface AssetsBinding {
    fetch: (request: Request) => Promise<Response>;
}

export interface WorkerEnv {
    APP_NAME: string;
    ALLOW_REGISTRATION: string;
    ADMIN_USERNAME?: string;
    ADMIN_PASSWORD_HASH?: string;
    SESSION_SECRET?: string;
    /**
     * The value `SESSION_SECRET` replaced, kept while a rotation is finished.
     * The wrapped vault key is sealed with the session secret, and this is only
     * ever read as a fallback so a rotation cannot lose the vault.
     */
    SESSION_SECRET_PREVIOUS?: string;
    ASSETS?: AssetsBinding;
    AUTH_KV?: VaultKV;
}

export interface HealthData {
    status: "ok";
    service: typeof SERVICE_NAME;
    version: string;
}

export interface ConfigData {
    appName: string;
    allowRegistration: boolean;
    version: string;
    capabilities: ReturnType<typeof snapshotCapabilities>;
}

/**
 * What the vault key routes seal with. It is the session secret: the Worker is
 * the party that opens the wrapped key, by the coordinator's 09:12 ruling, so it
 * has to be a secret the Worker already holds.
 */
const keySecrets = (env: WorkerEnv): VaultKeySecrets => ({
    current: env?.SESSION_SECRET,
    previous: env?.SESSION_SECRET_PREVIOUS,
});

export const API_PREFIX = "/api/";
export const API_VERSION_PREFIX = "/api/v1";

const READ_ONLY = ["GET", "HEAD"];

/**
 * `ALLOW_REGISTRATION` is a string var in `wrangler.jsonc`, so anything other
 * than the literal "true" keeps registration off.
 */
const isRegistrationAllowed = (env: WorkerEnv): boolean =>
    (env.ALLOW_REGISTRATION ?? "").trim().toLowerCase() === "true";

const appName = (env: WorkerEnv): string =>
    (env.APP_NAME ?? "").trim() || "onme";

const isApiRequest = (request: Request): boolean => {
    const pathname = new URL(request.url).pathname;
    return pathname === "/api" || pathname.startsWith(API_PREFIX);
};

const KNOWN_ROUTES = new Map<string, readonly string[]>([
    ["/health", READ_ONLY],
    ["/config", READ_ONLY],
    ["/auth/login", ["POST"]],
    ["/auth/logout", ["POST"]],
    ["/auth/session", ["GET"]],
    ["/icons", READ_ONLY],
]);

export const createApiApp = () => {
    const api = new Hono<{ Bindings: WorkerEnv }>({ strict: false }).basePath(API_VERSION_PREFIX);

    api.get("/health", (c) =>
        c.json(
            success<HealthData>({
                status: "ok",
                service: SERVICE_NAME,
                version: API_VERSION,
            }),
            200,
        ),
    );

    api.get("/config", (c) =>
        c.json(
            success<ConfigData>({
                appName: appName(c.env),
                allowRegistration: isRegistrationAllowed(c.env),
                version: API_VERSION,
                capabilities: snapshotCapabilities(),
            }),
            200,
        ),
    );

    return api;
};

const apiNotFound = () =>
    failure("NOT_FOUND", "Unknown API route");

const methodNotAllowed = (allowed: readonly string[]) =>
    failure("METHOD_NOT_ALLOWED", `Allowed methods: ${allowed.join(", ")}`);

/**
 * Handles one API request. Keeping this separate from the asset branch makes
 * the routing rules explicit and testable.
 */
const handleApi = async (
    app: Hono<{ Bindings: WorkerEnv }>,
    login: ReturnType<typeof createLogin>,
    vault: ReturnType<typeof createVaultHandler>,
    mcpAdmin: ReturnType<typeof createMcpAdminHandler>,
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext,
): Promise<Response> => {
    const pathname = new URL(request.url).pathname;
    const path = pathname.startsWith(API_VERSION_PREFIX + "/")
        ? pathname.slice(API_VERSION_PREFIX.length).replace(/\/$/, "")
        : "";
    const allowed = KNOWN_ROUTES.get(path);
    const method = request.method;
    const health = path === "/health";
    const auth = path.startsWith("/auth/");
    if (!health) {
        const username = env?.ADMIN_USERNAME || "alone";
        const hash = parsePasswordHash(env?.ADMIN_PASSWORD_HASH);
        const secret = env?.SESSION_SECRET;
        if (auth && (!hash || !secret || username.length > 128)) {
            return jsonResponse(failure("AUTH_UNAVAILABLE", "Administrator authentication is not configured"), 503);
        }
        const loginRequest = path === "/auth/login" && method === "POST";
        const logoutRequest = path === "/auth/logout" && method === "POST";
        if (loginRequest && !sameOrigin(request)) {
            return jsonResponse(failure("FORBIDDEN", "Same-origin request required"), 403);
        }
        if (loginRequest && hash && secret) {
            // The new cookie carries the current session generation. A KV read
            // that fails does not stop a login: the cookie is minted in the
            // pre-epoch shape, which is refused only once KV can answer again
            // and the generation has moved.
            const epoch = await readEpoch(env.AUTH_KV);
            const { response, password } = await login(
                request,
                username,
                hash,
                secret,
                epoch ?? undefined,
            );
            // Only after a proven password: the record that lets the client
            // keep its account key stable cannot be created by guessing. It
            // holds a public salt and a one-way verifier, never the password.
            if (response.ok && password && env.AUTH_KV)
                await rememberLogin(password, env.AUTH_KV).catch(
                    () => undefined,
                );
            return response;
        }

        const session =
            hash && secret
                ? await checkSession(request, username, secret, env.AUTH_KV)
                : { status: "absent" as const };
        // A session that KV could not check is a 503, not a 401: the caller
        // holds a cookie this Worker issued and asking for the password again
        // would not help.
        if (session.status === "unavailable")
            return jsonResponse(
                failure("SESSION_UNAVAILABLE", "Session storage is temporarily unavailable"),
                503,
            );
        if (session.status !== "valid") return jsonResponse(unauthorized(), 401);
        if (path === "/auth/session" && method === "GET") {
            // The answer is the session and, when KV has one, the public
            // account-key salt: the client needs the same salt on every page
            // load or its device name changes. Nothing here is a secret and
            // nothing here is a password — the vault password lives for one
            // page load in the browser's memory, which is why a reload asks for
            // it.
            const account = await readAccount(env.AUTH_KV).catch(
                () => undefined,
            );
            return jsonResponse(
                success({
                    username: session.username,
                    expiresAt: session.expiresAt,
                    ...(account && { kdf: account.kdf }),
                }),
                200,
            );
        }
        if (logoutRequest) {
            if (!sameOrigin(request)) {
                return jsonResponse(failure("FORBIDDEN", "Same-origin request required"), 403);
            }
            // Revocation first, and it fails closed: if the generation cannot
            // be bumped, the old cookie still works, so answering "signed out"
            // while keeping it valid would be a lie.
            const epoch = await bumpEpoch(env.AUTH_KV);
            if (epoch === undefined)
                return jsonResponse(
                    failure("LOGOUT_UNAVAILABLE", "Session storage is temporarily unavailable"),
                    503,
                );
            // The vault key and the encrypted Ente sessions stay in KV: the
            // session sign-in is the only way to reach them, and there is no
            // vault password left to re-file them after a sign-out.
            await forgetPassword(env.AUTH_KV).catch(() => undefined);
            const response = jsonResponse(success({}), 200);
            response.headers.set("Set-Cookie", sessionCookie("", 0));
            return response;
        }

        // An issuer's mark, looked up here so the browser only ever tells this
        // deployment the issuer. Signed in like every other data route.
        if (path === "/icons" && method === "GET")
            return resolveIssuerIcon(request, env.AUTH_KV);

        if (path === "/vault" || path.startsWith("/vault/")) {
            return vault(request, path, env.AUTH_KV, session, keySecrets(env));
        }

        // The MCP settings API: same session and same-origin rules as the rest
        // of the admin surface, and its own handler because it owns three KV
        // keys the vault does not know about.
        if (path === "/mcp" || path.startsWith("/mcp/")) {
            const allowedMcp = ["GET", "PUT", "POST", "DELETE"];
            if (!allowedMcp.includes(method)) {
                const response = jsonResponse(
                    methodNotAllowed(allowedMcp),
                    405,
                );
                response.headers.set("Allow", allowedMcp.join(", "));
                return response;
            }
            if (method !== "GET" && !sameOrigin(request))
                return jsonResponse(
                    failure("FORBIDDEN", "Same-origin request required"),
                    403,
                );
            return mcpAdmin(request, path, env.AUTH_KV, keySecrets(env));
        }
    }

    if (allowed && !allowed.includes(method)) {
        const response = jsonResponse(methodNotAllowed(allowed), 405);
        response.headers.set("Allow", allowed.join(", "));
        return response;
    }

    if (!allowed) {
        return jsonResponse(apiNotFound(), 404);
    }

    return app.fetch(request, env, ctx);
};

/**
 * Writes the account record the session endpoint reads back: the salt the client
 * derives its account key from, plus a one-way verifier. The password is the one
 * `login` just checked; it is not stored — the verifier is.
 */
async function rememberLogin(
    password: string,
    kv: NonNullable<WorkerEnv["AUTH_KV"]>,
) {
    if (password.length > 1024) return;
    return await rememberPassword(kv, password, {
        salt: base64(crypto.getRandomValues(new Uint8Array(16))),
        iterations: PASSWORD_ITERATIONS,
    });
}

const jsonResponse = (body: unknown, status: number): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
    });

const withSecurityHeaders = (response: Response): Response => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        response.headers.set(name, value);
    }

    return response;
};

/**
 * Headers for whatever the asset binding served.
 *
 * Every asset gets HSTS and nosniff. Documents also get the framing and referrer
 * rules. They are set here rather than copied from `_headers` so a page served
 * by this Worker is covered even if the static config is missing. A CSP is not
 * set: the frontend's `_headers` still owns that policy, see SEC-08 in
 * `REPORT-SECURITY-FIX.md`.
 */
const withAssetHeaders = (response: Response): Response => {
    try {
        response.headers.set("Strict-Transport-Security", SECURITY_HEADERS["Strict-Transport-Security"]!);
        response.headers.set("X-Content-Type-Options", "nosniff");
        if (response.headers.get("Content-Type")?.toLowerCase().startsWith("text/html")) {
            for (const [name, value] of Object.entries(HTML_SECURITY_HEADERS)) {
                response.headers.set(name, value);
            }
        }
    } catch {
        // An immutable response cannot be annotated; the `_headers` config is
        // still the deployment's baseline.
    }

    return response;
};

/**
 * `POST /mcp`.
 *
 * Every response is `no-store` (the security headers are applied by the caller),
 * carries the protocol revision, and is never cached by an intermediary if one
 * is ever put in front. The body of a GET or DELETE is answered by the handler
 * itself so the 405 keeps the MCP content type rather than this Worker's
 * envelope.
 */
const handleMcpEndpoint = async (
    mcp: ReturnType<typeof createMcpHandler>,
    request: Request,
    env: WorkerEnv,
): Promise<Response> => {
    if (!env?.AUTH_KV)
        return jsonResponse(
            failure("MCP_UNAVAILABLE", "MCP storage is not configured"),
            503,
        );
    return mcp(request, {
        kv: env.AUTH_KV,
        secrets: keySecrets(env),
        now: Date.now(),
    });
};

/**
 * True when the request is a browser asking for a page rather than a program
 * speaking the protocol: a GET that lists `text/html` first in `Accept`.
 *
 * `Accept` order is the discriminator on purpose. MCP clients send
 * `application/json` (or `application/json, text/event-stream`); a browser
 * navigating to `/mcp` sends
 * `text/html,application/xhtml+xml,application/xml;q=0.9,*\/*;q=0.8`. A bare `*`
 * and an explicit `text/html;q=0` must not count, or a JSON client sending a
 * wildcard would be handed a page.
 */
const wantsHtmlPage = (request: Request): boolean => {
    if (request.method !== "GET") return false;
    const accept = request.headers.get("Accept");
    if (!accept) return false;
    const [first] = accept.split(",");
    const [type, ...params] = (first ?? "").split(";");
    if (type?.trim().toLowerCase() !== "text/html") return false;
    const quality = params
        .map((param) => param.trim().toLowerCase())
        .find((param) => param.startsWith("q="));
    return !quality || (quality !== "q=0" && quality !== "q=0.0");
};

/**
 * `/mcp` is the one path served both as a protocol endpoint and as a page, which
 * is why this dispatch exists: `wrangler.jsonc` lists `/mcp` in
 * `run_worker_first` so an asset cannot swallow the endpoint, and the Worker
 * then has to send a browser to the static settings screen itself. A program
 * gets the MCP surface; a `GET` that surface would only answer with `405` gets
 * the page instead.
 *
 * POST is always the protocol: it is the only method MCP accepts, and no page
 * is ever reached by it.
 */
const handleMcpPath = async (
    assets: AssetsBinding | undefined,
    mcp: ReturnType<typeof createMcpHandler>,
    request: Request,
    env: WorkerEnv,
): Promise<Response> => {
    if (assets && wantsHtmlPage(request)) {
        // The binding has no file named `/mcp`; `mcp.html` is what the export
        // writes for that route, so the request is pointed at it rather than
        // relying on the binding's own html fallback.
        const page = new URL(request.url);
        page.pathname = `${MCP_PATH}.html`;
        return withAssetHeaders(await assets.fetch(new Request(page, request)));
    }

    return handleMcpEndpoint(mcp, request, env);
};

/**
 * Builds the full request handler. `/api/*` never reaches the asset binding;
 * everything else is delegated to it so the static frontend can be served from
 * the same origin.
 */
export const createWorker = () => {
    const api = createApiApp();
    const login = createLogin();
    const vault = createVaultHandler();
    const mcpAdmin = createMcpAdminHandler();
    const mcp = createMcpHandler();

    return {
        fetch: async (
            request: Request,
            env: WorkerEnv,
            ctx: ExecutionContext,
        ): Promise<Response> => {
            if (isApiRequest(request)) {
                return withSecurityHeaders(
                    await handleApi(
                        api,
                        login,
                        vault,
                        mcpAdmin,
                        request,
                        env,
                        ctx,
                    ),
                );
            }

            // MCP lives at the top level, not under `/api`: it is a protocol
            // endpoint for other programs, not part of this app's API. It is
            // listed in `run_worker_first` so this branch is reached at all —
            // the export's `mcp.html` would otherwise answer `POST /mcp`.
            if (new URL(request.url).pathname === MCP_PATH) {
                return withSecurityHeaders(
                    await handleMcpPath(env?.ASSETS, mcp, request, env),
                );
            }

            const assets = env?.ASSETS;
            if (typeof assets?.fetch !== "function") {
                return withSecurityHeaders(
                    jsonResponse(
                        failure(
                            "ASSETS_UNAVAILABLE",
                            "Static assets are not configured for this deployment",
                        ),
                        503,
                    ),
                );
            }

            try {
                return withAssetHeaders(await assets.fetch(request));
            } catch {
                return withSecurityHeaders(
                    jsonResponse(
                        failure(
                            "ASSETS_UNAVAILABLE",
                            "Static assets could not be served",
                        ),
                        503,
                    ),
                );
            }
        },
    };
};
