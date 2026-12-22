import { expect, test } from "vitest";
import { createWorker, type WorkerEnv } from "../src/app";
import { base64, derivePassword, PASSWORD_ITERATIONS } from "../src/password";
import { issueSession, SESSION_COOKIE } from "../src/session";
import type { VaultKV } from "../src/vault";
import { isWrappedVaultKey, openVaultKey } from "../src/vault-key";

/**
 * The vault key routes: account sign-in is the only unlock, the one-time
 * migration of an old vault, and the ways that can go wrong.
 *
 * Every key, envelope and secret below is a fixture. No request leaves this
 * process and nothing here touches a real vault.
 */

const origin = "https://worker.test";
const secret = "synthetic-session-signing-fixture";
const previousSecret = "synthetic-previous-session-secret";
const salt = new Uint8Array(16);
const hash = await derivePassword("synthetic login password", salt);
const b64 = (bytes: number, fill = 1) =>
    base64(new Uint8Array(bytes).fill(fill));

const envelopeOf = (vaultId: string) => ({
    version: 1 as const,
    vaultId,
    ciphertext: b64(48),
    nonce: b64(24),
    kdf: {
        algorithm: "argon2id" as const,
        salt: b64(16),
        opsLimit: 2,
        memLimit: 64 * 1024 * 1024,
    },
});

/** The client's new random-password wrap: opaque to the Worker. */
const wrapOf = () => ({ ciphertext: b64(48, 2), nonce: b64(24, 3) });

function fixture(options: { secrets?: Partial<WorkerEnv> } = {}) {
    const store = new Map<string, string>();
    const getOne = (key: string, type?: string) => {
        const value = store.get(key);
        if (value === undefined) return null;
        return type === "json" ? (JSON.parse(value) as unknown) : value;
    };
    const AUTH_KV: VaultKV = {
        get: (async (key: string | string[], type?: string) =>
            Array.isArray(key)
                ? new Map(key.map((id) => [id, getOne(id, type)]))
                : getOne(key, type)) as VaultKV["get"],
        put: async (key, value) => {
            if (typeof value !== "string") throw new Error("Expected text");
            store.set(key, value);
        },
        delete: async (key) => {
            store.delete(key);
        },
    };
    const env: WorkerEnv = {
        APP_NAME: "Auth Workers",
        ALLOW_REGISTRATION: "false",
        ADMIN_PASSWORD_HASH: `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${base64(salt)}$${base64(new Uint8Array(hash))}`,
        SESSION_SECRET: secret,
        AUTH_KV,
        ...options.secrets,
    };
    const worker = createWorker();
    const cookie = async (value = secret) =>
        `${SESSION_COOKIE}=${await issueSession("alone", value)}`;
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
                    Cookie: await cookie(),
                    Origin: origin,
                    "Content-Type": "application/json",
                    ...headers,
                },
                body: method === "GET" ? undefined : JSON.stringify(data),
            }),
            env,
            {} as ExecutionContext,
        );
        return {
            status: response.status,
            body: (await response.json()) as Record<string, any>,
        };
    };
    return { send, store, env, worker, cookie };
}

/** An old vault: meta and envelope, and no key record — the migration input. */
function seedOldVault(store: Map<string, string>) {
    const vaultId = crypto.randomUUID();
    store.set(
        "vault:meta",
        JSON.stringify({
            envelope: envelopeOf(vaultId),
            schemaVersion: 1,
            createdAt: 1,
        }),
    );
    store.set(
        "vault:index",
        JSON.stringify({ vaultRevision: 1, entries: [] }),
    );
    return { vaultId };
}

test("a signed-in tab receives the master key and nothing else does", async () => {
    const { send, store, worker, env } = fixture();
    const vaultId = crypto.randomUUID();
    const created = await send("/key", "POST", {
        key: b64(32, 9),
        vaultId,
        envelope: envelopeOf(vaultId),
        wrap: wrapOf(),
    });
    expect(created.status).toBe(201);
    expect(store.has("vault:key")).toBe(true);
    // The record is a sealed box, not the key.
    const record = JSON.parse(store.get("vault:key")!) as unknown;
    expect(isWrappedVaultKey(record)).toBe(true);
    expect(JSON.stringify(record)).not.toContain(b64(32, 9));

    const read = await send("/key");
    expect(read.status).toBe(200);
    expect(read.body.data).toEqual({ vaultId, key: b64(32, 9) });

    // No cookie: 401 before the vault route is reached at all.
    const anonymous = await worker.fetch(
        new Request(`${origin}/api/v1/vault/key`, {
            headers: { Accept: "application/json" },
        }),
        env,
        {} as ExecutionContext,
    );
    expect(anonymous.status).toBe(401);
});

test("an old vault needs its vault password once, then opens with the session", async () => {
    const { send, store } = fixture();
    const { vaultId } = seedOldVault(store);
    // Nothing is filed yet, so the key route says so instead of inventing one.
    expect(await send("/key")).toMatchObject({
        status: 404,
        body: { error: { code: "VAULT_KEY_MISSING" } },
    });
    expect(await send("/status")).toMatchObject({
        body: { data: { initialized: true, migrated: false } },
    });

    const migrated = await send("/key", "POST", {
        key: b64(32, 4),
        vaultId,
        envelope: envelopeOf(vaultId),
        wrap: wrapOf(),
    });
    expect(migrated.status).toBe(200);
    expect(store.get("vault:key:migrated:" + vaultId)).toBeTruthy();
    expect(await send("/status")).toMatchObject({
        body: { data: { initialized: true, migrated: true } },
    });
    // The entries are untouched: only the envelope that wraps the key moved.
    expect(JSON.parse(store.get("vault:index")!)).toEqual({
        vaultRevision: 1,
        entries: [],
    });
    expect(await send("/key")).toMatchObject({
        body: { data: { vaultId, key: b64(32, 4) } },
    });
    // A second migration is refused: the vault already opens with the session.
    expect(
        await send("/key", "POST", {
            key: b64(32, 5),
            vaultId,
            envelope: envelopeOf(vaultId),
            wrap: wrapOf(),
        }),
    ).toMatchObject({
        status: 409,
        body: { error: { code: "VAULT_ALREADY_MIGRATED" } },
    });
});

test("a retried migration is accepted and a different key is refused", async () => {
    const { send, store } = fixture();
    const { vaultId } = seedOldVault(store);
    const body = {
        key: b64(32, 6),
        vaultId,
        envelope: envelopeOf(vaultId),
        wrap: wrapOf(),
    };
    expect((await send("/key", "POST", body)).status).toBe(200);
    // A second tab cannot swap the key under an already-migrated vault.
    expect(
        await send("/key", "POST", { ...body, key: b64(32, 7) }),
    ).toMatchObject({
        status: 409,
        body: { error: { code: "VAULT_ALREADY_MIGRATED" } },
    });
    // Clearing the marker is how a half-finished migration looks; the retry
    // with the same key is then accepted instead of creating a second one.
    store.delete("vault:key:migrated:" + vaultId);
    const index = JSON.parse(store.get("vault:meta")!);
    delete index.migrated;
    store.set("vault:meta", JSON.stringify(index));
    expect(await send("/key", "POST", body)).toMatchObject({
        status: 200,
        body: { data: { vaultId, migrated: true } },
    });
});

test("a rotated session secret still opens the key and re-wraps it", async () => {
    const { send, store, env, worker } = fixture();
    const vaultId = crypto.randomUUID();
    await send("/key", "POST", {
        key: b64(32, 8),
        vaultId,
        envelope: envelopeOf(vaultId),
        wrap: wrapOf(),
    });

    // The deployment rotates SESSION_SECRET: the record is still sealed with the
    // old value, which is now only the fallback, and reading it re-wraps it.
    const rotated: WorkerEnv = {
        ...env,
        SESSION_SECRET: previousSecret,
        SESSION_SECRET_PREVIOUS: secret,
    };
    const response = await worker.fetch(
        new Request(`${origin}/api/v1/vault/key`, {
            headers: {
                Cookie: `${SESSION_COOKIE}=${await issueSession("alone", previousSecret)}`,
                Accept: "application/json",
            },
        }),
        rotated,
        {} as ExecutionContext,
    );
    expect(response.status).toBe(200);
    expect(((await response.json()) as any).data.key).toBe(b64(32, 8));

    // The stored record now opens with the new secret alone.
    const record = JSON.parse(store.get("vault:key")!) as unknown;
    expect(isWrappedVaultKey(record)).toBe(true);
    const opened = await openVaultKey(previousSecret, record as never);
    expect(opened && base64(opened)).toBe(b64(32, 8));
    // And the old secret no longer opens it: the rotation is complete.
    expect(await openVaultKey(secret, record as never)).toBeUndefined();
});

test("a record nothing can open is a 503, not a wrong password", async () => {
    const { send, store, env } = fixture();
    const vaultId = crypto.randomUUID();
    store.set(
        "vault:key",
        JSON.stringify({
            format: 1,
            vaultId,
            // 32 plaintext bytes that are not a sealed box.
            ciphertext: b64(48, 0),
            nonce: b64(12, 0),
            wrappedAt: 1,
        }),
    );
    expect(env.SESSION_SECRET).toBeTruthy();
    expect(await send("/key")).toMatchObject({
        status: 503,
        body: { error: { code: "VAULT_KEY_UNREADABLE" } },
    });
});

test("the legacy unlock, PIN, lock policy and password routes are gone", async () => {
    const { send, store } = fixture();
    const { vaultId } = seedOldVault(store);
    for (const [path, method, data] of [
        ["/unlock", "POST", { device: b64(32), account: b64(32) }],
        ["/pin", "PUT", { device: b64(32), name: b64(32) }],
        ["/security?device=" + b64(32), "GET", undefined],
        ["/lock-policy", "GET", undefined],
        ["/envelope", "PATCH", { envelope: envelopeOf(vaultId), baseVaultId: vaultId }],
        ["/init", "POST", { envelope: envelopeOf(vaultId) }],
    ] as const) {
        const answer = await send(path, method, data);
        expect({ path, status: answer.status }).toEqual({ path, status: 404 });
        expect(answer.body.error.code).toBe("NOT_FOUND");
    }
});

test("status treats a filed key record as migrated even without the meta marker", async () => {
    const { send, store } = fixture();
    const vaultId = crypto.randomUUID();
    expect(
        (
            await send("/key", "POST", {
                key: b64(32, 10),
                vaultId,
                envelope: envelopeOf(vaultId),
                wrap: wrapOf(),
            })
        ).status,
    ).toBe(201);
    const meta = JSON.parse(store.get("vault:meta")!) as Record<string, unknown>;
    delete meta.migrated;
    store.set("vault:meta", JSON.stringify(meta));
    expect(await send("/status")).toMatchObject({
        body: { data: { initialized: true, migrated: true } },
    });
});

test("signing out keeps the wrapped vault key and the encrypted Ente sessions", async () => {
    const { send, store, worker, env, cookie } = fixture();
    const vaultId = crypto.randomUUID();
    await send("/key", "POST", {
        key: b64(32, 11),
        vaultId,
        envelope: envelopeOf(vaultId),
        wrap: wrapOf(),
    });
    const source = crypto.randomUUID();
    await send("/sources", "PATCH", { id: source, displayName: "Fixture" });
    const box = { ciphertext: b64(30), nonce: b64(24) };
    await send(`/sources/${source}/session`, "PUT", box);

    const logout = await worker.fetch(
        new Request(`${origin}/api/v1/auth/logout`, {
            method: "POST",
            headers: { Cookie: await cookie(), Origin: origin },
        }),
        env,
        {} as ExecutionContext,
    );
    expect(logout.status).toBe(200);
    expect(store.has("vault:key")).toBe(true);
    expect(store.has(`vault:source:${source}:session`)).toBe(true);
    expect(await send("/key")).toMatchObject({
        status: 200,
        body: { data: { vaultId, key: b64(32, 11) } },
    });
});
