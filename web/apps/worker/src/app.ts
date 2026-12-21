import { Hono } from "hono";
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
    ASSETS?: AssetsBinding;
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
    (env.APP_NAME ?? "").trim() || "Auth Workers";

const isApiRequest = (request: Request): boolean => {
    const pathname = new URL(request.url).pathname;
    return pathname === "/api" || pathname.startsWith(API_PREFIX);
};

/**
 * Path below `/api/v1`, used to decide between 405 and 404 before dispatching.
 * A trailing slash is ignored, so `/api/v1/health/` resolves to `/health`, and
 * `/api`, `/api/` and `/api/v1` all resolve to `/`.
 */
const apiPath = (request: Request): string => {
    const pathname = new URL(request.url).pathname;
    if (!pathname.startsWith("/api")) {
        return "";
    }

    const rest = pathname.slice("/api".length).replace(/^\/v1(?=\/|$)/, "");
    const trimmed = rest.replace(/\/+$/, "");
    return trimmed === "" ? "/" : trimmed;
};

/**
 * Allowed methods per path. A path absent from this table is not implemented in
 * this scaffold, so it returns 404 rather than reaching a handler. Paths added
 * here must also exist on the Hono app.
 */
const KNOWN_ROUTES: Record<string, readonly string[]> = {
    "/health": READ_ONLY,
    "/config": READ_ONLY,
};

export const createApiApp = () => {
    const api = new Hono<{ Bindings: WorkerEnv }>().basePath(API_VERSION_PREFIX);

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
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext,
): Promise<Response> => {
    const path = apiPath(request);
    const allowed = KNOWN_ROUTES[path];
    const method = request.method.toUpperCase();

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

    return {
        fetch: async (
            request: Request,
            env: WorkerEnv,
            ctx: ExecutionContext,
        ): Promise<Response> => {
            if (isApiRequest(request)) {
                return withSecurityHeaders(
                    await handleApi(api, request, env, ctx),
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
