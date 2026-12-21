import { createVaultHandler, type VaultKV } from "./vault";
import { Hono } from "hono";
import { createLogin, sameOrigin, unauthorized } from "./login";
import { PASSWORD_ITERATIONS, base64, parsePasswordHash } from "./password";
import { readSession, sessionCookie } from "./session";
import {
    forgetPassword,
    provesPassword,
    rememberPassword,
} from "./auth-session";
import { snapshotCapabilities } from "./capabilities";
import {
    API_VERSION,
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
            const response = await login(request, username, hash, secret);
            // Only after a proven password: the record that lets the session
            // endpoint hand it back later cannot be created by guessing.
            if (response.ok && env.AUTH_KV)
                await rememberLogin(request, env.AUTH_KV).catch(
                    () => undefined,
                );
            return response;
        }

        const session = hash && secret && await readSession(request, username, secret);
        if (!session) return jsonResponse(unauthorized(), 401);
        if (path === "/auth/session" && method === "GET") {
            // The vault keeps nothing in the browser, so a reload has to be able
            // to re-derive the account key again, and that key comes from the
            // administrator password. The session is allowed to hand it back
            // exactly when the caller can prove it already knows it; a stolen or
            // replayed cookie alone proves nothing. The response is `no-store`
            // and the value never reaches a log.
            const proof = request.headers.get("x-auth-workers-proof");
            const account =
                proof === null
                    ? undefined
                    : await provesPassword(env.AUTH_KV, proof).catch(
                          () => undefined,
                      );
            return jsonResponse(
                success({
                    ...session,
                    ...(account && {
                        password: proof,
                        kdf: account.kdf,
                    }),
                }),
                200,
            );
        }
        if (logoutRequest) {
            if (!sameOrigin(request)) {
                return jsonResponse(failure("FORBIDDEN", "Same-origin request required"), 403);
            }
            if (env.AUTH_KV) {
                const cleanup = await vault(
                    new Request(request.url, {
                        method: "DELETE",
                        headers: request.headers,
                    }),
                    "/vault/sessions",
                    env.AUTH_KV,
                );
                if (!cleanup.ok) return cleanup;
            }
            // The password record goes with the session: a replayed cookie must
            // not be able to talk a reload back into the vault.
            await forgetPassword(env.AUTH_KV).catch(() => undefined);
            const response = jsonResponse(success({}), 200);
            response.headers.set("Set-Cookie", sessionCookie("", 0));
            return response;
        }
    }

    if (path === "/vault" || path.startsWith("/vault/")) {
        return vault(request, path, env.AUTH_KV);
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
 * Stores the password that just signed in, so a reload can ask the session
 * endpoint for it. The body was already validated by `login`, so the parse here
 * only has to agree with it.
 */
async function rememberLogin(
    request: Request,
    kv: NonNullable<WorkerEnv["AUTH_KV"]>,
) {
    const raw = await request.clone().text();
    const body = JSON.parse(raw) as { password?: unknown };
    if (typeof body.password !== "string" || body.password.length > 1024)
        return;
    return await rememberPassword(kv, body.password, {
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
 * Builds the full request handler. `/api/*` never reaches the asset binding;
 * everything else is delegated to it so the static frontend can be served from
 * the same origin.
 */
export const createWorker = () => {
    const api = createApiApp();
    const login = createLogin();
    const vault = createVaultHandler();

    return {
        fetch: async (
            request: Request,
            env: WorkerEnv,
            ctx: ExecutionContext,
        ): Promise<Response> => {
            if (isApiRequest(request)) {
                return withSecurityHeaders(
                    await handleApi(api, login, vault, request, env, ctx),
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
                return await assets.fetch(request);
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
