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

test("records restoration failures once without duplicating restored syncs", async () => {
    const recorded: unknown[] = [];
    let box: CipherBox | null = null;
    vi.stubGlobal(
        "fetch",
        vi.fn<typeof globalThis.fetch>(async (_url, init) => {
            if (init?.method === "PUT" && typeof init.body === "string") {
                box = JSON.parse(init.body) as CipherBox;
            }
            return Response.json({ success: true, data: { enabled: true, box } });
        }),
    );
    const makeStore = () =>
        createEnteSessionStore(
            vaultId,
            key,
            () => {},
            new AbortController().signal,
            {
                getSourceName: () => "Synthetic Ente",
                recordHistory: (entry) => recorded.push(entry),
            },
        );

    // Restored: recorded by createVaultEnteSync.track(), NOT by ente-sessions.
    await makeStore().save(sourceId, binding);
    expect((await makeStore().restore(sourceId, "open")).status).toBe(
        "restored",
    );
    expect(recorded).toHaveLength(0);

    // Expired: recorded once with trigger "bind" and failure { kind: "expired" }.
    await makeStore().save(sourceId, { ...binding, expiresAt: 1 });
    expect((await makeStore().restore(sourceId, "bind")).status).toBe(
        "expired",
    );
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
        sourceId,
        sourceName: "Synthetic Ente",
        trigger: "bind",
        ok: false,
        failure: { kind: "expired" },
    });

    // Decrypt failure: wrong key records once with failure { kind: "decrypt" }.
    const wrongKeyStore = createEnteSessionStore(
        vaultId,
        new Uint8Array(32).fill(5),
        () => {},
        new AbortController().signal,
        {
            getSourceName: () => "Synthetic Ente",
            recordHistory: (entry) => recorded.push(entry),
        },
    );
    expect(await wrongKeyStore.restore(sourceId, "manual")).toMatchObject({
        status: "error",
        failure: "decrypt",
    });
    expect(recorded).toHaveLength(2);
    expect(recorded[1]).toMatchObject({
        trigger: "manual",
        ok: false,
        failure: { kind: "decrypt" },
    });

    // Vault error: fetch rejects, recorded once with failure { kind: "vault" }.
    vi.stubGlobal(
        "fetch",
        vi.fn<typeof globalThis.fetch>(async () => {
            throw new Error("KV down");
        }),
    );
    expect(await makeStore().restore(sourceId, "open")).toMatchObject({
        status: "error",
        failure: "vault",
    });
    expect(recorded).toHaveLength(3);
    expect(recorded[2]).toMatchObject({
        trigger: "open",
        ok: false,
        failure: { kind: "vault" },
    });
});
