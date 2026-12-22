import { afterEach, expect, test, vi } from "vitest";
import {
    brandSlug,
    issuerHost,
    normalizeIssuer,
    remoteIconURL,
    resolveIssuerIcon,
} from "../src/icons";
import type { VaultKV } from "../src/vault";

/**
 * The remote issuer icon endpoint.
 *
 * No request leaves this process: `fetch` is stubbed for every test, and the KV
 * fixture is an in-memory map. The cases pin the brief's outbound rules — only
 * the issuer is sent, one fixed host per shape, one attempt, and the result is
 * cached in KV.
 */

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function fixture() {
    const store = new Map<string, string>();
    const kv: VaultKV = {
        get: (async (key: string | string[]) => {
            const read = (id: string) => store.get(id) ?? null;
            return Array.isArray(key)
                ? new Map(key.map((id) => [id, read(id)]))
                : read(key);
        }) as VaultKV["get"],
        put: async (key, value) => {
            if (typeof value !== "string") throw new Error("Expected text");
            store.set(key, value);
        },
        delete: async (key) => {
            store.delete(key);
        },
    };
    return { kv, store };
}

const imageResponse = (type = "image/png") =>
    new Response(png, { status: 200, headers: { "Content-Type": type } });

afterEach(() => {
    vi.unstubAllGlobals();
});

test("an issuer is trimmed, and impossible input is refused", () => {
    expect(normalizeIssuer("  Example\u0000 Bank\n")).toBe("Example Bank");
    expect(normalizeIssuer("   ")).toBeUndefined();
    expect(normalizeIssuer("x".repeat(121))).toBeUndefined();
});

test("a domain is read as a host; a brand name as a simple-icons slug", () => {
    expect(issuerHost("https://Example.com/login?x=1")).toBe("example.com");
    expect(issuerHost("example.com:8443")).toBe("example.com");
    expect(issuerHost("Example Bank")).toBeUndefined();
    expect(issuerHost("localhost")).toBeUndefined();
    expect(brandSlug("GitHub")).toBe("github");
    expect(brandSlug("Example Bank")).toBe("examplebank");
    expect(brandSlug("!")).toBeUndefined();

    expect(remoteIconURL("example.com")).toBe(
        "https://www.google.com/s2/favicons?domain=example.com&sz=64",
    );
    expect(remoteIconURL("GitHub")).toBe("https://cdn.simpleicons.org/github");
    // Only the issuer is ever in the outbound URL.
    expect(remoteIconURL("Example Bank")).not.toContain("account");
});

test("a found icon is fetched once, then answered from KV", async () => {
    const { kv } = fixture();
    const request = vi.fn(
        async (_url: string, _init?: RequestInit) => imageResponse(),
    );
    vi.stubGlobal("fetch", request);
    const url = "https://worker.test/api/v1/icons?issuer=GitHub";

    const first = await resolveIssuerIcon(new Request(url), kv);
    expect(first.status).toBe(200);
    expect(first.headers.get("Content-Type")).toBe("image/png");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0]).toBe(
        "https://cdn.simpleicons.org/github",
    );

    const second = await resolveIssuerIcon(new Request(url), kv);
    expect(second.status).toBe(200);
    // The network is not touched again for the same issuer.
    expect(request).toHaveBeenCalledTimes(1);
});

test("a missing icon is cached as a miss and never retried on this page", async () => {
    const { kv, store } = fixture();
    const request = vi.fn(async () => new Response("nope", { status: 404 }));
    vi.stubGlobal("fetch", request);
    const url = "https://worker.test/api/v1/icons?issuer=Example%20Gym";

    expect((await resolveIssuerIcon(new Request(url), kv)).status).toBe(404);
    expect((await resolveIssuerIcon(new Request(url), kv)).status).toBe(404);
    expect(request).toHaveBeenCalledTimes(1);
    expect([...store.values()]).toContain("miss");
});

test("a timeout is one attempt and falls back to a miss", async () => {
    const { kv } = fixture();
    const request = vi.fn(async () => {
        throw new DOMException("Timed out", "TimeoutError");
    });
    vi.stubGlobal("fetch", request);

    const response = await resolveIssuerIcon(
        new Request("https://worker.test/api/v1/icons?issuer=example.com"),
        kv,
    );
    expect(response.status).toBe(404);
    expect(request).toHaveBeenCalledTimes(1);
});

test("an empty issuer is a 400, and a non-image answer is a miss", async () => {
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => imageResponse()),
    );
    expect(
        (
            await resolveIssuerIcon(
                new Request("https://worker.test/api/v1/icons"),
                fixture().kv,
            )
        ).status,
    ).toBe(400);

    vi.stubGlobal(
        "fetch",
        vi.fn(
            async () =>
                new Response("<html></html>", {
                    headers: { "Content-Type": "text/html" },
                }),
        ),
    );
    expect(
        (
            await resolveIssuerIcon(
                new Request("https://worker.test/api/v1/icons?issuer=GitHub"),
                fixture().kv,
            )
        ).status,
    ).toBe(404);
});
