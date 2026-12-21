import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import {
    createWorker,
    type AssetsBinding,
    type ConfigData,
    type HealthData,
} from "../src/app";
import { issueSession, SESSION_COOKIE } from "../src/session";
import { base64, derivePassword, PASSWORD_ITERATIONS } from "../src/password";
import { capabilities } from "../src/capabilities";

const BASE = "https://auth.oonn.me";

const secret = "local-worker-test-secret";
const salt = new Uint8Array(16);
const hash = await derivePassword("local password", salt);
const makeEnv = (overrides: Partial<Record<string, unknown>> = {}) => ({
    APP_NAME: "OnMe",
    ALLOW_REGISTRATION: "false",
    ADMIN_PASSWORD_HASH: `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${base64(salt)}$${base64(new Uint8Array(hash))}`,
    SESSION_SECRET: secret,
    ...overrides,
});

const fetchWorker = async (
    path: string,
    init: { method?: string; env?: unknown; anonymous?: boolean } = {},
) => {
    const handler = createWorker();
    const env = (init.env ?? makeEnv()) as Parameters<
        typeof handler.fetch
    >[1];
    return handler.fetch(
        new Request(`${BASE}${path}`, {
            method: init.method ?? "GET",
            headers: init.anonymous ? {} : {
                Cookie: `${SESSION_COOKIE}=${await issueSession("alone", secret)}`,
            },
        }),
        env,
        {} as ExecutionContext,
    );
};

const readonlyCapabilities = capabilities;

/**
 * Flags that ship enabled. Each one is a reviewed change with its acceptance
 * evidence recorded in `enableWhen` and in `docs/upstream-audit.md`; the
 * environment must never add to this set, so every other flag stays `false`.
 */
const reviewedEnabledFlags = new Set([
    "kvVault",
    "enteCrossOriginPasskey",
]);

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
    it("returns authenticated config with registration disabled", async () => {
        const response = await fetchWorker("/api/v1/config");
        expect(response.status).toBe(200);

        const body = (await response.json()) as {
            success: boolean;
            data: ConfigData;
        };

        expect(body.success).toBe(true);
        expect(body.data.appName).toBe("OnMe");
        expect(body.data.allowRegistration).toBe(false);
    });

    it("enables only the reviewed flags and documents every enableWhen condition", async () => {
        const response = await fetchWorker("/api/v1/config");
        const body = (await response.json()) as { data: ConfigData };

        const entries = Object.entries(body.data.capabilities);
        expect(entries.length).toBeGreaterThan(0);

        // The vault is on by default and the passkey hand-off is on because its
        // upstream support was verified in source; everything else stays behind
        // its documented evidence gate.
        const onByDefault = ["kvVault", "enteCrossOriginPasskey"];
        for (const [name, flag] of entries) {
            expect(flag.enabled, name).toBe(onByDefault.includes(name));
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

        // Setting an environment variable never turns a flag on: the answer is
        // exactly what the capability module declares.
        for (const [name, flag] of Object.entries(body.data.capabilities)) {
            expect(flag.enabled).toBe(readonlyCapabilities[name]?.enabled ?? false);
            expect(flag.enabled, name).toBe(onByDefault.includes(name));
        }
        expect(body.data.allowRegistration).toBe(true);
    });

    it("falls back to a default app name when the var is empty", async () => {
        const response = await fetchWorker("/api/v1/config", {
            env: makeEnv({ APP_NAME: "  " }),
        });
        const body = (await response.json()) as { data: ConfigData };
        expect(body.data.appName).toBe("OnMe");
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

describe("administrator authentication", () => {
    const fixture = (env = makeEnv()) => {
        const handler = createWorker();
        return (path: string, init?: RequestInit) => handler.fetch(
            new Request(`${BASE}/api/v1${path}`, init), env, {} as ExecutionContext,
        );
    };
    const login = (username = "alone", password = "local password", origin = BASE) => ({
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
    });

    it("round-trips the derived password and verifies the signed session", async () => {
        const request = fixture();
        const response = await request("/auth/login", login());
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ success: true, data: { username: "alone" } });
        const cookie = response.headers.get("Set-Cookie")!;
        expect(cookie).toContain("; Max-Age=28800; Path=/; HttpOnly; Secure; SameSite=Lax");
        const session = await request("/auth/session", { headers: { Cookie: cookie } });
        expect(await session.json()).toEqual({
            success: true, data: { username: "alone", expiresAt: expect.any(String) },
        });
        expect((await request("/config", { headers: { Cookie: cookie } })).status).toBe(200);

        const tampered = cookie.replace(/=./, "=a");
        expect(tampered).not.toEqual(cookie);
        expect((await request("/auth/session", { headers: { Cookie: tampered } })).status).toBe(401);

        const logout = await request("/auth/logout", { method: "POST", headers: { Cookie: cookie, Origin: BASE } });
        expect(logout.status).toBe(200);
        expect(logout.headers.get("Set-Cookie")).toBe(
            `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
        );
    });

    it("rejects a signed session at its expiry boundary", async () => {
        const start = Date.now();
        const clock = vi.spyOn(Date, "now").mockReturnValue(start);
        try {
            const token = await issueSession("alone", secret);
            clock.mockReturnValue(start + 8 * 60 * 60 * 1000);
            expect((await fixture()("/auth/session", {
                headers: { Cookie: `${SESSION_COOKIE}=${token}` },
            })).status).toBe(401);
        } finally {
            clock.mockRestore();
        }
    });

    it("returns identical failures for unequal-length usernames and incorrect passwords", async () => {
        const request = fixture();
        const badUser = await request("/auth/login", login("不同"));
        const badPassword = await request("/auth/login", login("alone", "wrong"));
        expect(badUser.status).toBe(401);
        expect(badPassword.status).toBe(401);
        expect(await badUser.json()).toEqual(await badPassword.json());
    });

    it("blocks anonymous API access except health and sets no-store on failures", async () => {
        const request = fixture();
        for (const path of ["/config", "/unknown", "/auth/session"]) {
            const response = await request(path);
            expect(response.status).toBe(401);
            expect(response.headers.get("Cache-Control")).toBe("no-store");
        }
        expect((await request("/health")).status).toBe(200);
    });

    it("rejects cross-origin login and logout and requests without Origin", async () => {
        const request = fixture();
        expect((await request("/auth/login", login("alone", "local password", "https://other.invalid"))).status).toBe(403);
        expect((await request("/auth/login", { ...login(), headers: {} })).status).toBe(403);
        expect((await request("/auth/logout", {
            method: "POST", headers: {
                Origin: "https://other.invalid",
                Cookie: `${SESSION_COOKIE}=${await issueSession("alone", secret)}`,
            },
        })).status).toBe(403);
    });

    it("limits simultaneous failed attempts and permits retries after the window", async () => {
        const request = fixture();
        const results = await Promise.all(Array.from({ length: 6 }, () =>
            request("/auth/login", login("alone", "wrong")),
        ));
        expect(results.map(({ status }) => status).sort()).toEqual([401, 401, 401, 401, 401, 429]);
        expect(results.find(({ status }) => status === 429)?.headers.get("Retry-After")).toBe("900");
        const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 15 * 60 * 1000);
        try {
            expect((await request("/auth/login", login())).status).toBe(200);
        } finally {
            clock.mockRestore();
        }
    });

    it.each(["ADMIN_PASSWORD_HASH", "SESSION_SECRET"])("fails closed without %s", async (binding) => {
        const request = fixture(makeEnv({ [binding]: undefined }));
        expect((await request("/auth/login", login())).status).toBe(503);
        expect((await request("/auth/session")).status).toBe(503);
        expect((await request("/auth/logout", { method: "POST", headers: { Origin: BASE } })).status).toBe(503);
        expect((await request("/config")).status).toBe(401);
        expect((await request("/health")).status).toBe(200);
    });
});
