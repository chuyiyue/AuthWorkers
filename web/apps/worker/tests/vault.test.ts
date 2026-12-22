import { expect, test } from "vitest";
import { createWorker, type WorkerEnv } from "../src/app";
import { base64, derivePassword, PASSWORD_ITERATIONS } from "../src/password";
import { issueSession, SESSION_COOKIE } from "../src/session";
import type { VaultKV } from "../src/vault";

const origin = "https://worker.test";
const secret = "synthetic-session-signing-fixture";
const salt = new Uint8Array(16);
const hash = await derivePassword("synthetic login password", salt);
const cookie = `${SESSION_COOKIE}=${await issueSession("alone", secret)}`;
const b64 = (bytes: number) => base64(new Uint8Array(bytes));
const envelope = {
    version: 1,
    vaultId: crypto.randomUUID(),
    ciphertext: b64(48),
    nonce: b64(24),
    kdf: {
        algorithm: "argon2id",
        salt: b64(16),
        opsLimit: 2,
        memLimit: 64 * 1024 * 1024,
    },
};
const box = { ciphertext: b64(30), nonce: b64(24) };
/** The master key a new vault files under the account sign-in. */
const masterKey = b64(32);
/**
 * The creation body: the key and the envelope that wraps it. The envelope here
 * is a fixture — the Worker never opens it, it only checks its shape — so one
 * random-password wrap per vault is all a test needs.
 */
const createBody = () => ({
    key: masterKey,
    vaultId: envelope.vaultId,
    envelope,
    wrap: { ciphertext: b64(48), nonce: b64(24) },
});

function fixture() {
    const store = new Map<string, string>();
    const getOne = (key: string, type?: string) => {
        const value = store.get(key);
        return value === undefined
            ? null
            : type === "json"
              ? (JSON.parse(value) as unknown)
              : value;
    };
    let failNextIndexWrite = false;
    const AUTH_KV: VaultKV = {
        get: (async (key: string | string[], type?: string) =>
            Array.isArray(key)
                ? new Map(key.map((id) => [id, getOne(id, type)]))
                : getOne(key, type)) as VaultKV["get"],
        put: async (key, value) => {
            if (typeof value !== "string") throw new Error("Expected text");
            if (key === "vault:index" && failNextIndexWrite) {
                failNextIndexWrite = false;
                throw new Error("Synthetic write failure");
            }
            store.set(key, value);
        },
        delete: async (key) => {
            store.delete(key);
        },
        list: (async ({
            prefix = "",
            cursor,
        }: {
            prefix?: string;
            cursor?: string;
        }) => {
            const names = [...store.keys()]
                .filter((key) => key.startsWith(prefix))
                .sort();
            const start = cursor ? Number(cursor) : 0;
            const page = names.slice(start, start + 2);
            const next = start + page.length;
            const listComplete = next >= names.length;
            return {
                keys: page.map((name) => ({ name })),
                list_complete: listComplete,
                ...(listComplete ? {} : { cursor: String(next) }),
            };
        }) as unknown as KVNamespace["list"],
    };
    const env: WorkerEnv = {
        APP_NAME: "Auth Workers",
        ALLOW_REGISTRATION: "false",
        ADMIN_PASSWORD_HASH: `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${base64(salt)}$${base64(new Uint8Array(hash))}`,
        SESSION_SECRET: secret,
        AUTH_KV,
    };
    const worker = createWorker();
    const send = async (
        path: string,
        method = "GET",
        data?: object,
        headers?: Record<string, string>,
    ) => {
        const response = await worker.fetch(
            new Request(`${origin}/api/v1/vault${path}`, {
                method,
                headers: {
                    Cookie: cookie,
                    Origin: origin,
                    "Content-Type": "application/json",
                    ...headers,
                },
                body: JSON.stringify(data),
            }),
            env,
            {} as ExecutionContext,
        );
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        return {
            status: response.status,
            body: (await response.json()) as unknown,
        };
    };
    return {
        send,
        store,
        failIndexWrite: () => {
            failNextIndexWrite = true;
        },
    };
}

test("initializes, creates, batches, updates and deletes with a consistent index", async () => {
    const { send, store } = fixture();
    const id = crypto.randomUUID();
    const absent = crypto.randomUUID();
    expect(await send("/status")).toMatchObject({
        status: 200,
        body: { data: { initialized: false, entryCount: 0, vaultRevision: 0 } },
    });
    expect(await send("")).toMatchObject({
        status: 404,
        body: { error: { code: "VAULT_NOT_INITIALIZED" } },
    });
    expect((await send("/key", "POST", createBody())).status).toBe(201);
    // Creating twice is refused: the vault exists and its key is filed.
    expect(await send("/key", "POST", createBody())).toMatchObject({
        status: 409,
        body: { error: { code: "VAULT_ALREADY_MIGRATED" } },
    });
    // And the key comes back to the signed-in tab.
    expect(await send("/key")).toMatchObject({
        status: 200,
        body: { data: { vaultId: envelope.vaultId, key: masterKey } },
    });
    expect((await send("/entries", "POST", { id, ...box })).status).toBe(201);
    expect((await send("/entries", "POST", { id, ...box })).status).toBe(409);
    expect(
        await send("/entries/batch", "POST", { ids: [id, absent] }),
    ).toMatchObject({
        body: {
            data: { entries: [{ id, revision: 1, ...box }], missing: [absent] },
        },
    });
    expect(
        await send(`/entries/${id}`, "PUT", { ...box, baseRevision: 2 }),
    ).toMatchObject({
        status: 409,
        body: { error: { code: "REVISION_CONFLICT", revision: 1 } },
    });
    expect(
        (await send(`/entries/${id}`, "PUT", { ...box, baseRevision: 1 }))
            .status,
    ).toBe(200);
    expect(await send("")).toMatchObject({
        body: {
            data: {
                envelope,
                vaultRevision: 2,
                index: { vaultRevision: 2, entries: [{ id, revision: 2 }] },
            },
        },
    });
    expect(
        await send(`/entries/${id}`, "DELETE", { baseRevision: 1 }),
    ).toMatchObject({
        status: 409,
        body: { error: { code: "REVISION_CONFLICT", revision: 2 } },
    });
    expect(
        (await send(`/entries/${id}`, "DELETE", { baseRevision: 2 })).status,
    ).toBe(200);
    expect(await send("/status")).toMatchObject({
        body: { data: { initialized: true, vaultRevision: 3, entryCount: 0 } },
    });
    expect(store.has(`vault:entry:${id}`)).toBe(false);
    expect(await send("/entries/batch", "POST", { ids: [id] })).toMatchObject({
        body: { data: { entries: [], missing: [id] } },
    });
});

test("requires a session and same origin, rejects plaintext and malformed or oversized bodies", async () => {
    const { send } = fixture();
    expect(
        (await send("/status", "GET", undefined, { Cookie: "" })).status,
    ).toBe(401);
    expect(
        (
            await send("/key", "POST", createBody(), {
                Origin: "https://elsewhere.test",
            })
        ).status,
    ).toBe(403);
    expect(
        (
            await send("/key", "POST", {
                ...createBody(),
                envelope: { ...envelope, secret: "fixture" },
            })
        ).status,
    ).toBe(400);
    expect(
        (
            await send("/key", "POST", {
                ...createBody(),
                envelope: {
                    ...envelope,
                    kdf: { ...envelope.kdf, opsLimit: 100 },
                },
            })
        ).status,
    ).toBe(400);
    expect((await send("/key", "POST", createBody())).status).toBe(201);
    expect(
        (
            await send("/entries", "POST", {
                id: crypto.randomUUID(),
                ...box,
                issuer: "fixture",
            })
        ).status,
    ).toBe(400);
    expect(
        (await send("/entries", "POST", { id: "invalid", ...box })).status,
    ).toBe(400);
    expect(
        (
            await send("/entries", "POST", {
                id: crypto.randomUUID(),
                ...box,
                nonce: "bad!",
            })
        ).status,
    ).toBe(400);
    expect(
        (
            await send("/entries", "POST", {
                id: crypto.randomUUID(),
                ...box,
                ciphertext: "A".repeat(25000),
            })
        ).status,
    ).toBe(413);
    expect(
        (
            await send("/entries/batch", "POST", {
                ids: Array.from({ length: 501 }, () => crypto.randomUUID()),
            })
        ).status,
    ).toBe(400);
});

test("rolls back a failed create or update when the backing KV accepts recovery", async () => {
    const { send, store, failIndexWrite } = fixture();
    const id = crypto.randomUUID();
    await send("/key", "POST", createBody());
    failIndexWrite();
    expect((await send("/entries", "POST", { id, ...box })).status).toBe(503);
    expect(store.has(`vault:entry:${id}`)).toBe(false);
    expect((await send("/entries", "POST", { id, ...box })).status).toBe(201);
    failIndexWrite();
    expect(
        (await send(`/entries/${id}`, "PUT", { ...box, baseRevision: 1 }))
            .status,
    ).toBe(503);
    expect(await send("/entries/batch", "POST", { ids: [id] })).toMatchObject({
        body: { data: { entries: [{ id, revision: 1 }], missing: [] } },
    });
});

test("patches vault labels independently and returns them from both reads", async () => {
    const { send, store } = fixture();
    const patch = { displayName: "Synthetic vault", note: "Test metadata" };
    expect((await send("/meta", "PATCH", patch)).status).toBe(404);
    await send("/key", "POST", createBody());
    const originalMeta = JSON.parse(store.get("vault:meta")!);
    const originalIndex = store.get("vault:index");
    expect(await send("/meta", "PATCH", patch)).toMatchObject({
        status: 200,
        body: { data: patch },
    });
    const updated = { ...patch, note: "" };
    expect(await send("/meta", "PATCH", { note: "" })).toMatchObject({
        status: 200,
        body: { data: updated },
    });
    expect(await send("/status")).toMatchObject({
        body: { data: { ...updated, initialized: true, vaultRevision: 0 } },
    });
    expect(await send("")).toMatchObject({
        body: { data: { ...updated, envelope, vaultRevision: 0 } },
    });
    expect(JSON.parse(store.get("vault:meta")!)).toEqual({
        ...originalMeta,
        ...updated,
    });
    expect(store.get("vault:index")).toBe(originalIndex);
});

test("guards metadata PATCH and rejects fields outside the plaintext allowlist", async () => {
    const { send, store } = fixture();
    await send("/key", "POST", createBody());
    const initialMeta = store.get("vault:meta");
    const patch = { displayName: "Synthetic" };
    expect((await send("/meta", "PATCH", patch, { Cookie: "" })).status).toBe(
        401,
    );
    for (const Origin of ["", "https://elsewhere.test"]) {
        expect((await send("/meta", "PATCH", patch, { Origin })).status).toBe(
            403,
        );
    }
    for (const invalid of [
        {},
        { ...patch, secret: "synthetic" },
        { ...patch, issuer: "synthetic" },
        { displayName: null },
        { note: { secret: "synthetic" } },
        { displayName: "x".repeat(101) },
        { note: "x".repeat(1001) },
    ]) {
        expect((await send("/meta", "PATCH", invalid)).status).toBe(400);
    }
    expect(store.get("vault:meta")).toBe(initialMeta);
    expect(
        (
            await send("/meta", "PATCH", {
                displayName: "x".repeat(100),
                note: "x".repeat(1000),
            })
        ).status,
    ).toBe(200);
});

test("stores UI settings as an opaque box and refuses stale writes", async () => {
    const { send, store } = fixture();
    await send("/key", "POST", createBody());
    expect(await send("/settings")).toMatchObject({
        status: 200,
        body: { data: { box: null, revision: 0 } },
    });
    const meta = () => JSON.parse(store.get("vault:meta")!);
    expect(meta().settings).toBeUndefined();

    const first = { ...box, baseRevision: 0 };
    expect(await send("/settings", "PUT", first)).toMatchObject({
        status: 200,
        body: { data: { revision: 1 } },
    });
    expect(await send("/settings")).toMatchObject({
        body: { data: { box, revision: 1 } },
    });
    // Stored under the meta record, and only as a box plus a revision: the
    // Worker never sees what the preferences say.
    expect(meta().settings).toEqual({ ...box, revision: 1 });

    const stale = { ...box, ciphertext: b64(33), baseRevision: 0 };
    expect(await send("/settings", "PUT", stale)).toMatchObject({
        status: 409,
        body: { error: { code: "SETTINGS_CONFLICT", revision: 1 } },
    });
    expect(meta().settings).toEqual({ ...box, revision: 1 });

    expect(
        (await send("/settings", "PUT", { ...box, baseRevision: 1 })).body,
    ).toMatchObject({ data: { revision: 2 } });

    for (const invalid of [
        {},
        { ciphertext: box.ciphertext, nonce: box.nonce },
        { ...box, baseRevision: -1 },
        { ...box, baseRevision: 1.5 },
        { ...box, baseRevision: 2, extra: "synthetic" },
        { ciphertext: "synthetic", nonce: box.nonce, baseRevision: 2 },
    ])
        expect((await send("/settings", "PUT", invalid)).status).toBe(400);
    expect((await send("/settings", "PATCH", {})).status).toBe(405);
});

test("uses independent direct-read indexes and entries for Ente sources", async () => {
    const { send, store } = fixture();
    const a = crypto.randomUUID();
    const b = crypto.randomUUID();
    const id = crypto.randomUUID();
    await send("/key", "POST", createBody());
    expect((await send(`?sourceId=${a}`)).status).toBe(404);
    for (const source of [a, b]) {
        expect(
            (
                await send("/sources", "PATCH", {
                    id: source,
                    displayName: source,
                })
            ).status,
        ).toBe(200);
    }
    for (const source of [a, b]) {
        expect(
            (await send(`/entries?sourceId=${source}`, "POST", { id, ...box }))
                .status,
        ).toBe(201);
        expect(
            (
                await send(`/entries/batch?sourceId=${source}`, "POST", {
                    ids: [id],
                })
            ).body,
        ).toMatchObject({ data: { entries: [{ id }], missing: [] } });
        expect(store.has(`vault:source:${source}:index`)).toBe(true);
        expect(store.has(`vault:source:${source}:entry:${id}`)).toBe(true);
    }
    expect(
        (await send("/entries/batch", "POST", { ids: [id] })).body,
    ).toMatchObject({ data: { entries: [], missing: [id] } });
    expect(
        (
            await send(`/entries/${id}?sourceId=${a}`, "DELETE", {
                baseRevision: 1,
            })
        ).status,
    ).toBe(200);
    expect(store.has(`vault:source:${b}:entry:${id}`)).toBe(true);
});

test("re-saving an existing source recreates a missing partition index", async () => {
    const { send, store } = fixture();
    await send("/key", "POST", createBody());
    const source = crypto.randomUUID();
    expect(
        (
            await send("/sources", "PATCH", {
                id: source,
                displayName: "Fixture",
            })
        ).status,
    ).toBe(200);
    expect(store.has(`vault:source:${source}:index`)).toBe(true);
    store.delete(`vault:source:${source}:index`);
    expect(
        (
            await send("/sources", "PATCH", {
                id: source,
                displayName: "Fixture again",
            })
        ).status,
    ).toBe(200);
    expect(store.has(`vault:source:${source}:index`)).toBe(true);
    expect((await send(`?sourceId=${source}`)).status).toBe(200);
});

test("Ente sessions are opaque, authorized, source scoped, and removable", async () => {
    const { send, store } = fixture();
    const a = crypto.randomUUID();
    const b = crypto.randomUUID();
    const path = (id: string) => `/sources/${id}/session`;
    await send("/key", "POST", createBody());
    for (const id of [a, b])
        await send("/sources", "PATCH", { id, displayName: "Fixture" });
    expect((await send(path(a), "GET", undefined, { Cookie: "" })).status).toBe(
        401,
    );
    expect(
        (await send(path(a), "PUT", box, { Origin: "https://other.invalid" }))
            .status,
    ).toBe(403);
    expect(
        (await send(path(a), "PUT", { ...box, token: "fixture" })).status,
    ).toBe(400);
    expect(
        (
            await send(path(a), "PUT", {
                ciphertext: "A".repeat(25000),
                nonce: box.nonce,
            })
        ).status,
    ).toBe(413);
    expect((await send(path(a), "PUT", box)).status).toBe(200);
    expect((await send(path(b))).body).toMatchObject({
        data: { enabled: true, box: null },
    });
    expect((await send(path(a))).body).toMatchObject({
        data: { enabled: true, box },
    });
    expect((await send(path(a), "DELETE")).status).toBe(200);
    expect(store.has(`vault:source:${a}:session`)).toBe(false);
    expect((await send(path(b), "PUT", { enabled: false })).status).toBe(200);
    expect((await send(path(b), "PUT", box)).status).toBe(409);
    expect((await send(path(a), "PUT", box)).status).toBe(200);
    expect((await send("/sessions", "DELETE")).status).toBe(200);
    expect(store.has(`vault:source:${a}:session`)).toBe(false);
    expect((await send(path(b))).body).toMatchObject({
        data: { enabled: false, box: null },
    });
});

test("status reports a damaged index or key record without failing the request", async () => {
    const { send, store } = fixture();
    await send("/key", "POST", createBody());
    store.delete("vault:index");
    expect(await send("/status")).toMatchObject({
        status: 200,
        body: { data: { initialized: true, damaged: true, entryCount: 0 } },
    });
    store.set("vault:index", JSON.stringify({ vaultRevision: 0, entries: [] }));
    store.delete("vault:key");
    expect(await send("/status")).toMatchObject({
        status: 200,
        body: { data: { initialized: true, damaged: true, migrated: true } },
    });
    store.set("vault:meta", "not-json");
    expect(await send("/status")).toMatchObject({
        status: 503,
        body: { error: { code: "VAULT_META_DAMAGED" } },
    });
});

test("a confirmed reset removes every vault key and leaves the rest of KV alone", async () => {
    const { send, store } = fixture();
    const entryId = crypto.randomUUID();
    const source = crypto.randomUUID();
    const sourceEntry = crypto.randomUUID();
    const box = { ciphertext: b64(30), nonce: b64(24) };
    await send("/key", "POST", createBody());
    await send("/sources", "PATCH", { id: source, displayName: "Fixture" });
    await send("/sources/" + source + "/session", "PUT", box);
    await send("/entries", "POST", { id: entryId, ...box });
    await send(`/entries?sourceId=${source}`, "POST", {
        id: sourceEntry,
        ...box,
    });
    await send("/sync-history", "PUT", { ...box, baseRevision: 0 });
    store.set("vault:stale-test-key", "leftover");
    store.set("auth:epoch", "0");

    expect((await send("/reset", "POST", {})).status).toBe(400);
    expect(
        (
            await send(
                "/reset",
                "POST",
                { confirm: true },
                { Origin: "https://elsewhere.test" },
            )
        ).status,
    ).toBe(403);
    expect(store.get("vault:meta")).toBeTruthy();

    expect(await send("/reset", "POST", { confirm: true })).toMatchObject({
        status: 200,
        body: { success: true },
    });
    expect([...store.keys()].filter((key) => key.startsWith("vault:"))).toEqual(
        [],
    );
    expect(store.get("auth:epoch")).toBe("0");
    expect(await send("/status")).toMatchObject({
        body: { data: { initialized: false } },
    });
    // The recovered deployment can create its vault again from the same door.
    expect((await send("/key", "POST", createBody())).status).toBe(201);
    expect(await send("/status")).toMatchObject({
        body: { data: { initialized: true } },
    });
});

test("stores sync history as an independent opaque box and refuses stale writes", async () => {
    const { send, store } = fixture();
    await send("/key", "POST", createBody());
    const initialMeta = store.get("vault:meta");

    expect(await send("/sync-history")).toMatchObject({
        status: 200,
        body: { data: { box: null, revision: 0 } },
    });
    expect(store.has("vault:sync-history")).toBe(false);

    // Auth and origin guards apply.
    expect(
        (await send("/sync-history", "GET", undefined, { Cookie: "" })).status,
    ).toBe(401);
    expect(
        (
            await send(
                "/sync-history",
                "PUT",
                { ...box, baseRevision: 0 },
                { Origin: "https://elsewhere.test" },
            )
        ).status,
    ).toBe(403);

    // Source-scoped query param is refused.
    expect(
        (await send(`/sync-history?sourceId=${crypto.randomUUID()}`)).status,
    ).toBe(400);

    // First write creates independent KV key without modifying vault:meta.
    expect(
        await send("/sync-history", "PUT", { ...box, baseRevision: 0 }),
    ).toMatchObject({
        status: 200,
        body: { data: { revision: 1 } },
    });
    expect(store.get("vault:meta")).toBe(initialMeta);
    expect(JSON.parse(store.get("vault:sync-history")!)).toEqual({
        ...box,
        revision: 1,
    });
    expect(await send("/sync-history")).toMatchObject({
        status: 200,
        body: { data: { box, revision: 1 } },
    });

    // Stale write returns 409 with current revision.
    const stale = { ...box, ciphertext: b64(33), baseRevision: 0 };
    expect(await send("/sync-history", "PUT", stale)).toMatchObject({
        status: 409,
        body: { error: { code: "SYNC_HISTORY_CONFLICT", revision: 1 } },
    });
    expect(JSON.parse(store.get("vault:sync-history")!)).toEqual({
        ...box,
        revision: 1,
    });

    // Next valid write succeeds.
    expect(
        await send("/sync-history", "PUT", { ...box, baseRevision: 1 }),
    ).toMatchObject({
        status: 200,
        body: { data: { revision: 2 } },
    });

    // Shape validation and method guards.
    for (const invalid of [
        {},
        { ciphertext: box.ciphertext, nonce: box.nonce },
        { ...box, baseRevision: -1 },
        { ...box, baseRevision: 1.5 },
        { ...box, baseRevision: 2, extra: "plaintext" },
        { ciphertext: "not-base64", nonce: box.nonce, baseRevision: 2 },
    ]) {
        expect((await send("/sync-history", "PUT", invalid)).status).toBe(400);
    }
    expect((await send("/sync-history", "PATCH", {})).status).toBe(405);

    // Damaged record reports 503.
    store.set("vault:sync-history", "not-json");
    expect(await send("/sync-history")).toMatchObject({
        status: 503,
        body: { error: { code: "VAULT_SYNC_HISTORY_DAMAGED" } },
    });
});

test("reset still works when the vault metadata is unreadable", async () => {
    const { send, store } = fixture();
    await send("/key", "POST", createBody());
    store.set("vault:meta", "not-json");
    expect(await send("/reset", "POST", { confirm: true })).toMatchObject({
        status: 200,
    });
    expect([...store.keys()].filter((key) => key.startsWith("vault:"))).toEqual(
        [],
    );
});
