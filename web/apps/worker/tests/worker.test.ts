import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import {
    createWorker,
    type AssetsBinding,
    type ConfigData,
    type HealthData,
} from "../src/app";
import { capabilities } from "../src/capabilities";

const BASE = "https://auth.oonn.me";

const makeEnv = (overrides: Partial<Record<string, unknown>> = {}) => ({
    APP_NAME: "Auth Workers",
    ALLOW_REGISTRATION: "false",
    ...overrides,
});

const fetchWorker = async (
    path: string,
    init: { method?: string; env?: unknown } = {},
) => {
    const handler = createWorker();
    const env = (init.env ?? makeEnv()) as Parameters<
        typeof handler.fetch
    >[1];
    return handler.fetch(
        new Request(`${BASE}${path}`, { method: init.method ?? "GET" }),
        env,
        {} as ExecutionContext,
    );
};

const readonlyCapabilities = capabilities;

describe("GET /api/v1/health", () => {
    it("returns the success envelope with no sensitive information", async () => {
        const response = await fetchWorker("/api/v1/health");
        expect(response.status).toBe(200);
        expect(response.headers.get("Content-Type")).toContain(
            "application/json",
        );

        const body = (await response.json()) as {
            success: boolean;
            data: HealthData;
        };

        expect(body.success).toBe(true);
        expect(body.data.status).toBe("ok");
        expect(body.data.service).toBe("auth-workers");
        expect(typeof body.data.version).toBe("string");
        expect(body.data.version.length).toBeGreaterThan(0);
        expect(Object.keys(body.data).sort()).toEqual([
            "service",
            "status",
            "version",
        ]);
    });

    it("serves the default export entrypoint", async () => {
        const response = await worker.fetch(
            new Request(`${BASE}/api/v1/health`),
            makeEnv() as never,
            {} as ExecutionContext,
        );
        expect(response.status).toBe(200);
    });

    it("sets Cache-Control: no-store", async () => {
        const response = await fetchWorker("/api/v1/health");
        expect(response.headers.get("Cache-Control")).toBe("no-store");
    });
});

describe("GET /api/v1/config", () => {
    it("returns public config with registration disabled", async () => {
        const response = await fetchWorker("/api/v1/config");
        expect(response.status).toBe(200);

        const body = (await response.json()) as {
            success: boolean;
            data: ConfigData;
        };

        expect(body.success).toBe(true);
        expect(body.data.appName).toBe("Auth Workers");
        expect(body.data.allowRegistration).toBe(false);
    });

    it("keeps every capability flag disabled with an enableWhen condition", async () => {
        const response = await fetchWorker("/api/v1/config");
        const body = (await response.json()) as { data: ConfigData };

        const entries = Object.entries(body.data.capabilities);
        expect(entries.length).toBeGreaterThan(0);

        for (const [name, flag] of entries) {
            expect(flag.enabled, `${name} must default to false`).toBe(false);
            expect(
                typeof flag.enableWhen,
                `${name} must document enableWhen`,
            ).toBe("string");
            expect(flag.enableWhen.length).toBeGreaterThan(0);
        }
    });

    it("covers every flag declared in the capability module", async () => {
        const response = await fetchWorker("/api/v1/config");
        const body = (await response.json()) as { data: ConfigData };
        expect(Object.keys(body.data.capabilities).sort()).toEqual(
            Object.keys(readonlyCapabilities).sort(),
        );
    });

    it("never enables a flag from the environment", async () => {
        const response = await fetchWorker("/api/v1/config", {
            env: makeEnv({
                ALLOW_REGISTRATION: "true",
                WORKERS_STATIC_ASSETS_VERIFIED: "true",
                ENTE_CLOUD_READ: "true",
            }),
        });
        const body = (await response.json()) as { data: ConfigData };

        for (const flag of Object.values(body.data.capabilities)) {
            expect(flag.enabled).toBe(false);
        }
        expect(body.data.allowRegistration).toBe(true);
    });

    it("falls back to a default app name when the var is empty", async () => {
        const response = await fetchWorker("/api/v1/config", {
            env: makeEnv({ APP_NAME: "  " }),
        });
        const body = (await response.json()) as { data: ConfigData };
        expect(body.data.appName).toBe("Auth Workers");
    });

    it("sets Cache-Control: no-store", async () => {
        const response = await fetchWorker("/api/v1/config");
        expect(response.headers.get("Cache-Control")).toBe("no-store");
    });
});

describe("error envelope", () => {
    it("returns 404 with the uniform error structure for unknown API routes", async () => {
        const response = await fetchWorker("/api/v1/nope");
        expect(response.status).toBe(404);
        expect(response.headers.get("Cache-Control")).toBe("no-store");

        const body = await response.json();
        expect(body).toEqual({
            success: false,
            error: {
                code: "NOT_FOUND",
                message: expect.any(String),
            },
        });
    });

    it("returns 404 for an unknown API version", async () => {
        const response = await fetchWorker("/api/v2/health");
        expect(response.status).toBe(404);
        const body = (await response.json()) as { success: boolean };
        expect(body.success).toBe(false);
    });

    it("returns 404 for the bare API root", async () => {
        const response = await fetchWorker("/api");
        expect(response.status).toBe(404);
        const body = (await response.json()) as { success: boolean };
        expect(body.success).toBe(false);
    });

    it("returns 405 for a disallowed method on a known route", async () => {
        const response = await fetchWorker("/api/v1/health", {
            method: "POST",
        });
        expect(response.status).toBe(405);
        expect(response.headers.get("Allow")).toBe("GET, HEAD");

        const body = await response.json();
        expect(body).toEqual({
            success: false,
            error: {
                code: "METHOD_NOT_ALLOWED",
                message: expect.any(String),
            },
        });
    });

    it("returns 405 for DELETE on config", async () => {
        const response = await fetchWorker("/api/v1/config", {
            method: "DELETE",
        });
        expect(response.status).toBe(405);
        const body = (await response.json()) as { success: boolean };
        expect(body.success).toBe(false);
    });
});

describe("security headers", () => {
    it("sets no-store and nosniff on API responses", async () => {
        const response = await fetchWorker("/api/v1/health");
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    });

    it("sets no-store on API errors too", async () => {
        const response = await fetchWorker("/api/v1/missing");
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    });
});

describe("non-API requests", () => {
    it("delegates to the ASSETS binding", async () => {
        const assets: AssetsBinding = {
            fetch: vi.fn(async () => new Response("<html>ok</html>", {
                status: 200,
                headers: { "Content-Type": "text/html" },
            })),
        };

        const response = await fetchWorker("/some/page", {
            env: makeEnv({ ASSETS: assets }),
        });

        expect(assets.fetch).toHaveBeenCalledTimes(1);
        const forwarded = (assets.fetch as ReturnType<typeof vi.fn>).mock
            .calls[0]?.[0] as Request;
        expect(new URL(forwarded.url).pathname).toBe("/some/page");
        expect(response.status).toBe(200);
        expect(await response.text()).toBe("<html>ok</html>");
    });

    it("does not send API requests to ASSETS", async () => {
        const assets: AssetsBinding = { fetch: vi.fn() };

        await fetchWorker("/api/v1/health", {
            env: makeEnv({ ASSETS: assets }),
        });

        expect(assets.fetch).not.toHaveBeenCalled();
    });

    it("returns the uniform 503 error when the binding is missing", async () => {
        const response = await fetchWorker("/");
        expect(response.status).toBe(503);
        expect(response.headers.get("Cache-Control")).toBe("no-store");

        const body = await response.json();
        expect(body).toEqual({
            success: false,
            error: {
                code: "ASSETS_UNAVAILABLE",
                message: expect.any(String),
            },
        });
    });

    it("returns 503 instead of throwing when the binding fails", async () => {
        const assets: AssetsBinding = {
            fetch: vi.fn(async () => {
                throw new Error("boom");
            }),
        };

        const response = await fetchWorker("/", {
            env: makeEnv({ ASSETS: assets }),
        });

        expect(response.status).toBe(503);
        const body = (await response.json()) as { success: boolean };
        expect(body.success).toBe(false);
    });
});

describe("logging", () => {
    it("never logs request bodies, cookies or authorization headers", async () => {
        const spies = [
            vi.spyOn(console, "log"),
            vi.spyOn(console, "info"),
            vi.spyOn(console, "warn"),
            vi.spyOn(console, "error"),
            vi.spyOn(console, "debug"),
        ];

        const handler = createWorker();
        await handler.fetch(
            new Request(`${BASE}/api/v1/health`, {
                method: "GET",
                headers: {
                    Cookie: "session=secret-value",
                    Authorization: "Bearer secret-token",
                },
            }),
            makeEnv() as never,
            {} as ExecutionContext,
        );

        const logged = spies
            .flatMap((spy) => spy.mock.calls)
            .map((call) => call.join(" "))
            .join("\n");

        expect(logged).not.toContain("secret-value");
        expect(logged).not.toContain("secret-token");
        spies.forEach((spy) => spy.mockRestore());
    });
});
