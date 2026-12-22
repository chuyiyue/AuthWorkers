import { afterEach, expect, test, vi } from "vitest";
import {
    loadRemoteIssuerIcon,
    remoteIssuerIconURL,
    resetRemoteIssuerIcons,
} from "../src/components/auth-workers/issuer-icon-remote";

/**
 * The browser half of the remote icon lookup.
 *
 * Only the issuer goes into the URL, one lookup runs per issuer, and a failure
 * resolves to `undefined` so the caller keeps drawing the letter avatar.
 */

afterEach(() => {
    vi.unstubAllGlobals();
    resetRemoteIssuerIcons();
});

test("the lookup URL carries the issuer and nothing else", () => {
    expect(remoteIssuerIconURL("Example Bank")).toBe(
        "/api/v1/icons?issuer=Example%20Bank",
    );
    expect(remoteIssuerIconURL("  a+b&c  ")).toBe(
        "/api/v1/icons?issuer=a%2Bb%26c",
    );
});

test("the same issuer is looked up once, even when many rows ask", async () => {
    const request = vi.fn(async () => {
        return new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { "Content-Type": "image/png" },
        });
    });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:remote-icon" });

    expect(await loadRemoteIssuerIcon("GitHub")).toBe("blob:remote-icon");
    // Case and spacing normalise to the same issuer key.
    expect(await loadRemoteIssuerIcon("github")).toBe("blob:remote-icon");
    expect(request).toHaveBeenCalledTimes(1);
});

test("a non-image answer, a failure or an empty issuer resolves to nothing", async () => {
    vi.stubGlobal(
        "fetch",
        vi.fn(
            async () =>
                new Response("<html></html>", {
                    status: 200,
                    headers: { "Content-Type": "text/html" },
                }),
        ),
    );
    expect(await loadRemoteIssuerIcon("Example Gym")).toBeUndefined();

    resetRemoteIssuerIcons();
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
            throw new DOMException("Timed out", "TimeoutError");
        }),
    );
    expect(await loadRemoteIssuerIcon("Example Bank")).toBeUndefined();
    expect(await loadRemoteIssuerIcon("   ")).toBeUndefined();
});
