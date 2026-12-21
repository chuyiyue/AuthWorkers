import { afterEach, expect, test, vi } from "vitest";
import {
    decryptEnteBinding,
    encryptEnteBinding,
} from "../src/services/auth-workers/vault/ente-session-storage";
import { createEnteSessionStore } from "../src/services/auth-workers/vault/ente-sessions";
import type { CipherBox } from "../src/services/auth-workers/vault/types";

vi.mock("../src/services/auth-workers/sync/ente", () => ({
    createVaultEnteSync: () => ({
        syncNow: async () => ({ state: "complete" }),
    }),
}));
vi.mock("ente-base/http", () => ({ isHTTP401Error: () => false }));

const binding = { token: "synthetic-token", masterKey: "A".repeat(43) + "=" };
const key = new Uint8Array(32);
const vaultId = crypto.randomUUID();
const sourceId = crypto.randomUUID();

afterEach(() => vi.unstubAllGlobals());

test("session ciphertext authenticates vault and source", async () => {
    const box = await encryptEnteBinding(binding, vaultId, sourceId, key);
    expect(JSON.stringify(box)).not.toContain(binding.token);
    await expect(
        decryptEnteBinding(box, vaultId, sourceId, key),
    ).resolves.toEqual(binding);
    await expect(
        decryptEnteBinding(box, vaultId, crypto.randomUUID(), key),
    ).rejects.toThrow();
    await expect(
        decryptEnteBinding(box, crypto.randomUUID(), sourceId, key),
    ).rejects.toThrow();
});

test("restores remotely, reports expiry, and keeps nothing in the browser when disabled", async () => {
    let box: CipherBox | null = null;
    let enabled = true;
    // A settings-only app writes no browser copy; the stub fails the test if
    // anyone starts again.
    const storing: string[] = [];
    vi.stubGlobal("localStorage", {
        getItem: (id: string) => {
            storing.push(id);
            return null;
        },
        setItem: (id: string) => storing.push(id),
        removeItem: (id: string) => storing.push(id),
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
        if (init?.method === "PUT") {
            if (typeof init.body !== "string")
                throw new Error("Missing session body");
            expect(init.body).not.toContain(binding.token);
            const body = JSON.parse(init.body) as
                CipherBox | { enabled: false };
            if ("enabled" in body) {
                enabled = false;
                box = null;
            } else box = body;
        }
        if (init?.method === "DELETE") box = null;
        return Response.json({ success: true, data: { enabled, box } });
    });
    vi.stubGlobal("fetch", fetch);
    const store = () =>
        createEnteSessionStore(
            vaultId,
            key,
            () => {},
            new AbortController().signal,
        );
    await store().save(sourceId, binding);
    expect((await store().restore(sourceId)).status).toBe("restored");
    await store().setEnabled(sourceId, false);
    expect(box).toBeNull();
    fetch.mockClear();
    await store().save(sourceId, { ...binding, expiresAt: 1 });
    expect(fetch.mock.calls.map(([, options]) => options?.method)).toEqual([
        "GET",
    ]);
    expect(storing).toEqual([]);
    // With sync off nothing is stored anywhere, so the next save is a no-op and
    // the source reads as never bound rather than as an expired session.
    expect(await store().restore(sourceId)).toMatchObject({
        status: "never-bound",
        syncEnabled: false,
    });
    await store().remove(sourceId);
    expect(storing).toEqual([]);
    expect((await store().restore(sourceId)).status).toBe("never-bound");
});
