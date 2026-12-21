import { afterEach, expect, test, vi } from "vitest";
import { syncEnteReadonly } from "../src/services/auth-workers/ente-readonly";

vi.mock("@/services/code", () => import("../src/services/code"));
vi.mock("ente-base/app", () => ({
    clientPackageName: "auth",
    isDesktop: false,
}));
vi.mock("ente-base/origins", () => ({
    apiURL: (path: string, query?: Record<string, string>) =>
        `https://api.ente.com${path}?${new URLSearchParams(query)}`,
}));
vi.mock("ente-base/token", () => ({
    ensureAuthToken: () => {
        throw new Error("Unexpected persisted token access");
    },
}));
vi.mock("ente-base/log", () => ({ default: { error: vi.fn() } }));
vi.mock("ente-auth-wasm", () => ({
    decryptBox: () => "fixture-auth-key",
    decryptMetadataJSON: ({ encryptedData }: { encryptedData: string }) => {
        if (encryptedData === "unreadable")
            throw new Error("Fixture decryption failure");
        return encryptedData;
    },
}));

const session = { token: "fixture-token", masterKey: "fixture-master-key" };
const options = () => ({ signal: new AbortController().signal });
const key = () => Response.json({ encryptedKey: "fixture", header: "header" });
const uri = (name: string, display = {}) =>
    `otpauth://totp/${name}?secret=PLACEHOLDER&codeDisplay=${encodeURIComponent(JSON.stringify(display))}`;
const row = (id: string, updatedAt: number, encryptedData: string | null) => ({
    id,
    updatedAt,
    encryptedData,
    header: encryptedData === null ? null : "header",
    isDeleted: encryptedData === null,
});
const page = (...diff: ReturnType<typeof row>[]) => Response.json({ diff });

afterEach(() => vi.unstubAllGlobals());

test("scans to the empty page and counts active, failed, trashed and deleted entries separately", async () => {
    const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(key())
        .mockResolvedValueOnce(
            page(
                row("deleted", 1, uri("Old")),
                row("active", 2, uri("Before")),
            ),
        )
        .mockResolvedValueOnce(
            page(
                row(
                    "active",
                    3,
                    uri("After", { pinned: true, tags: ["fixture"] }),
                ),
                row("deleted", 4, null),
                row("trashed", 5, uri("Trash", { trashed: true })),
                row("bad-uri", 6, "invalid"),
                row("bad-ciphertext", 7, "unreadable"),
                row("bad-display", 8, uri("Invalid", { trashed: "yes" })),
            ),
        )
        .mockResolvedValueOnce(page());
    vi.stubGlobal("fetch", fetch);
    const onStatus = vi.fn();

    const result = await syncEnteReadonly(session, { ...options(), onStatus });

    expect(result.entries).toEqual([
        {
            id: "active",
            issuer: "After",
            account: "After",
            type: "totp",
            pinned: true,
            tags: ["fixture"],
            readonly: true,
        },
    ]);
    expect(result.trashedCount).toBe(1);
    expect(result.status).toMatchObject({
        state: "ready",
        syncedCount: 1,
        failedCount: 3,
        deletedCount: 1,
        lastSyncAt: expect.any(Number),
    });
    expect(onStatus.mock.calls.map(([status]) => status.state)).toEqual([
        "authenticating",
        "syncing",
    ]);
    expect(
        fetch.mock.calls
            .slice(1)
            .map(([url]) => new URL(String(url)).searchParams.get("sinceTime")),
    ).toEqual(["0", "2", "8"]);
    for (const [url, init] of fetch.mock.calls) {
        expect(String(url)).not.toContain(session.token);
        expect(init).toMatchObject({
            cache: "no-store",
            redirect: "error",
            headers: { "X-Auth-Token": session.token },
        });
    }
});

test("classifies an HTTP 401 during the diff as session expiry", async () => {
    const response = new Response(null, { status: 401 });
    Object.defineProperty(response, "url", {
        value: "https://api.ente.com/authenticator/entity/diff",
    });
    vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(key()).mockResolvedValueOnce(response),
    );
    const result = await syncEnteReadonly(session, {
        ...options(),
        lastSyncAt: 123,
    });
    expect(result.entries).toEqual([]);
    expect(result.status).toMatchObject({
        state: "session-expired",
        lastSyncAt: 123,
    });
});

test("gives a safe network or CORS error when fetch rejects", async () => {
    vi.stubGlobal(
        "fetch",
        vi.fn().mockRejectedValue(new TypeError("private fixture detail")),
    );
    const { status } = await syncEnteReadonly(session, options());
    expect(status.state).toBe("error");
    expect(status.errorMessage).toContain("CORS");
    expect(status.errorMessage).not.toContain("private fixture detail");
});
