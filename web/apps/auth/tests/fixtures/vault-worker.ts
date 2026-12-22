import {
    createVaultEnvelope,
    encryptEntry,
    newVaultKey,
} from "../../src/services/auth-workers/vault/crypto";
import type {
    CipherBox,
    EnteProvider,
    VaultEnvelope,
} from "../../src/services/auth-workers/vault/types";
import { sealVaultKey, type WrappedVaultKey } from "./worker-bridge";

/**
 * A synthetic Worker for the client tests.
 *
 * It mirrors `apps/worker/src/vault.ts` and `apps/worker/src/vault-key.ts`
 * closely enough that the client is exercised against the contract rather than
 * against a mock that always says yes: one `vault:key` record sealed under a
 * stand-in for `SESSION_SECRET`, the one-time migration marker, the
 * `migrated` flag on the status, and the same codes for the same refusals.
 * Every value here is a fixture and no request leaves this process.
 *
 * The vault password and the PIN are gone (Roye 2026-12-22 09:11), so nothing
 * in this fixture can be unlocked with a password: the session cookie is the
 * whole proof and `GET /vault/key` is the whole unlock. The single exception is
 * `legacyVault`, which builds a vault sealed under a password by the version
 * that still had one — that is what the migration path is tested against.
 */

/** The stand-in for `SESSION_SECRET`; the fixture "deployment secret". */
export const sessionSecret = "fixture-session-secret-0000000000000000";

export interface FakeVault {
    envelope: VaultEnvelope;
    entries: Map<string, unknown>;
    providers: EnteProvider[];
    /** Last sealed preferences box; the Worker never reads inside it. */
    settings?: { ciphertext: string; nonce: string; revision: number };
}

export interface FakeState {
    vault?: FakeVault;
    /** The kv record `vault:key`, exactly as the Worker stores it. */
    keyRecord?: WrappedVaultKey;
    /** The one-time migration marker; written after the key record. */
    migrated?: { vaultId: string; migratedAt: number };
    /** True once the vault predates vault-password removal and is unmigrated. */
    legacy?: boolean;
    /** Encrypted Ente session records, keyed by source id. */
    sessions?: Map<string, CipherBox | { enabled: false }>;
    /** Provider partition indexes present in KV (`vault:source:<id>:index`). */
    partitionIndexes?: Set<string>;
    /** Simulates a KV read that has not caught up with a provider write yet. */
    staleSnapshot?: boolean;
    /** When true, the next provider write fails before touching KV. */
    failProviderSave?: boolean;
    signedIn: boolean;
    /** Every request the client made, for the "nothing local" assertions. */
    calls: string[];
}

export const newState = (): FakeState => ({
    signedIn: true,
    calls: [],
    partitionIndexes: new Set(),
});

const respond = (data: unknown, status = 200) =>
    Promise.resolve(
        Response.json(
            status >= 400
                ? { success: false, error: data }
                : { success: true, data },
            { status },
        ),
    );

const failure = (code: string, message: string, status: number) =>
    respond({ code, message }, status);

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const keyBytes = (value: unknown) => {
    if (typeof value !== "string") return undefined;
    try {
        const bytes = Uint8Array.from(atob(value), (char) =>
            char.charCodeAt(0),
        );
        return bytes.length === 32 && base64(bytes) === value
            ? bytes
            : undefined;
    } catch {
        return undefined;
    }
};

const sameKey = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((byte, index) => byte === b[index]);

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The fields `storeKey` accepts, and nothing else. */
const writeBody = (body: unknown) => {
    if (typeof body !== "object" || body === null || Array.isArray(body))
        return undefined;
    const value = body as Record<string, unknown>;
    const key = keyBytes(value.key);
    if (!key || typeof value.vaultId !== "string" || !UUID.test(value.vaultId))
        return undefined;
    const fields = Object.keys(value).sort().join(",");
    if (fields === "key,vaultId") return { key, vaultId: value.vaultId };
    if (
        fields === "envelope,key,vaultId,wrap" &&
        typeof value.envelope === "object" &&
        value.envelope !== null &&
        (value.envelope as VaultEnvelope).vaultId === value.vaultId &&
        typeof value.wrap === "object" &&
        value.wrap !== null
    )
        return {
            key,
            vaultId: value.vaultId,
            envelope: value.envelope as VaultEnvelope,
            wrap: value.wrap as CipherBox,
        };
    return undefined;
};

/** `GET /vault/key` for a vault that has been filed under the sign-in. */
async function handover(state: FakeState) {
    if (!state.keyRecord)
        return failure(
            "VAULT_KEY_MISSING",
            "This vault has not been migrated to account sign-in yet",
            404,
        );
    const { openVaultKey } = await import("./worker-bridge");
    const key = await openVaultKey(sessionSecret, state.keyRecord);
    if (!key)
        return failure(
            "VAULT_KEY_UNREADABLE",
            "The vault key cannot be read with this deployment's secret",
            503,
        );
    return respond({ vaultId: state.keyRecord.vaultId, key: base64(key) });
}

/**
 * `POST /vault/key` for both the first run and the one-time migration.
 *
 * The order matters and is the same as the Worker's: key record, then the
 * marker, then (for a new vault) the meta. Nothing is marked migrated before
 * there is a key that opens the entries.
 */
async function storeKey(state: FakeState, body: unknown) {
    const request = writeBody(body);
    if (!request) return failure("INVALID_REQUEST", "invalid", 400);
    const existingVault = state.vault;
    const creating = existingVault === undefined;
    if (creating) {
        if (!request.envelope)
            return failure("INVALID_REQUEST", "envelope", 400);
    } else {
        if (state.migrated)
            return failure(
                "VAULT_ALREADY_MIGRATED",
                "This vault already opens with the account sign-in",
                409,
            );
        if (
            !request.envelope ||
            existingVault.envelope.vaultId !== request.vaultId
        )
            return failure(
                "ENVELOPE_CONFLICT",
                "The vault changed while the migration was running",
                409,
            );
    }
    if (state.keyRecord) {
        const { openVaultKey } = await import("./worker-bridge");
        const existing = await openVaultKey(sessionSecret, state.keyRecord);
        const matches = existing ? sameKey(existing, request.key) : false;
        if (!matches)
            return failure(
                "VAULT_KEY_EXISTS",
                "A different vault key is already stored",
                409,
            );
        return respond({ vaultId: request.vaultId, migrated: true });
    }
    const record = await sealVaultKey(
        sessionSecret,
        request.vaultId,
        request.key,
    );
    if (creating) {
        state.migrated = { vaultId: request.vaultId, migratedAt: Date.now() };
        state.keyRecord = record;
        state.sessions = new Map();
        state.partitionIndexes = new Set();
        state.vault = {
            envelope: request.envelope!,
            entries: new Map(),
            providers: [],
        };
        return respond({ vaultId: request.vaultId, migrated: true }, 201);
    }
    existingVault.envelope = request.envelope!;
    state.keyRecord = record;
    state.migrated = { vaultId: request.vaultId, migratedAt: Date.now() };
    state.legacy = false;
    return respond({ vaultId: request.vaultId, migrated: true });
}

const statusOf = (state: FakeState) =>
    state.vault
        ? (() => {
              const keyPresent = state.keyRecord !== undefined;
              const metaMigrated = state.migrated !== undefined;
              return {
                  initialized: true,
                  entryCount: state.vault.entries.size,
                  vaultRevision: state.vault.entries.size,
                  // An old vault has an envelope and no key record; a new one is
                  // filed under the sign-in from the request that creates it.
                  migrated:
                      state.legacy && !state.migrated
                          ? false
                          : metaMigrated || keyPresent,
                  ...(metaMigrated && !keyPresent ? { damaged: true } : {}),
              };
          })()
        : { initialized: false, entryCount: 0, vaultRevision: 0 };

/**
 * The routes.
 *
 * `path` is what `vaultApi` asked for, relative to `api/v1/vault`; the same
 * string a reader finds in `apps/worker/src/vault.ts`.
 */
export function fakeWorker(state: FakeState) {
    return async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body
            ? (JSON.parse(String(init.body)) as Record<string, unknown>)
            : undefined;
        const parsed = new URL(url, "https://vault.test");
        const path =
            url
                .slice(url.indexOf("/api/v1/vault") + "/api/v1/vault".length)
                .split("?")[0] ?? "";
        const sourceId = parsed.searchParams.get("sourceId") ?? undefined;
        state.calls.push(`${method} ${path}`);
        if (!state.signedIn) return failure("UNAUTHORIZED", "signed out", 401);
        if (method !== "GET" && init?.headers) {
            const headers = JSON.stringify(init.headers);
            // The only thing this client may send is JSON: no password, no
            // PIN, no vault key in a header.
            if (headers.includes("x-auth-workers"))
                return failure("FORBIDDEN", "no proof header", 403);
        }

        if (path === "/status") return respond(statusOf(state));
        if (path === "/key") {
            if (method === "GET") return await handover(state);
            return await storeKey(state, body);
        }
        if (path === "/reset") {
            if (method !== "POST")
                return failure("METHOD_NOT_ALLOWED", "method", 405);
            if (body?.confirm !== true)
                return failure("INVALID_REQUEST", "confirm required", 400);
            const removed = state.vault ? state.vault.entries.size + 4 : 0;
            state.vault = undefined;
            state.keyRecord = undefined;
            state.migrated = undefined;
            state.legacy = false;
            state.sessions = new Map();
            state.partitionIndexes = new Set();
            return respond({ removed });
        }
        // Everything below needs an initialised vault, like the Worker's gate.
        if (!state.vault) return failure("VAULT_NOT_INITIALIZED", "none", 404);
        if (path === "") {
            if (method !== "GET")
                return failure("METHOD_NOT_ALLOWED", "method", 405);
            if (sourceId && sourceId !== "kv") {
                if (!state.vault.providers.some(({ id }) => id === sourceId))
                    return failure(
                        "SOURCE_NOT_FOUND",
                        "Vault source not found",
                        404,
                    );
                if (!state.partitionIndexes?.has(sourceId))
                    return failure(
                        "VAULT_SOURCE_DAMAGED",
                        "Vault source index is missing or damaged",
                        503,
                    );
                return respond({
                    envelope: state.vault.envelope,
                    index: { vaultRevision: 0, entries: [] },
                    vaultRevision: 0,
                });
            }
            return respond({
                providers: state.staleSnapshot ? [] : state.vault.providers,
                envelope: state.vault.envelope,
                index: {
                    vaultRevision: state.vault.entries.size,
                    entries: [...state.vault.entries.values()].map(
                        (entry) => entry as object,
                    ),
                },
                vaultRevision: state.vault.entries.size,
            });
        }
        const sessionMatch = /^\/sources\/([^/]+)\/session$/.exec(path);
        if (path === "/sources" && method === "PATCH") {
            if (state.failProviderSave) {
                state.failProviderSave = false;
                return failure("VAULT_UNAVAILABLE", "synthetic failure", 503);
            }
            const input = body as {
                id: string;
                displayName: string;
                mode?: "display" | "mirror";
            };
            const existing = state.vault.providers.find(
                ({ id }) => id === input.id,
            );
            (state.partitionIndexes ??= new Set()).add(input.id);
            const provider: EnteProvider = {
                id: input.id,
                type: "ente",
                displayName: input.displayName,
                ...(input.mode !== undefined
                    ? { mode: input.mode }
                    : existing?.mode !== undefined
                      ? { mode: existing.mode }
                      : {}),
            };
            state.vault.providers = [
                ...state.vault.providers.filter(({ id }) => id !== input.id),
                provider,
            ];
            return respond(provider);
        }
        if (sessionMatch) {
            const id = sessionMatch[1]!;
            if (!state.vault.providers.some(({ id: p }) => p === id))
                return failure(
                    "SOURCE_NOT_FOUND",
                    "Vault source not found",
                    404,
                );
            const sessions = (state.sessions ??= new Map());
            if (method === "GET") {
                const record = sessions.get(id);
                return respond(
                    record && "enabled" in record
                        ? { enabled: false, box: null }
                        : { enabled: true, box: record ?? null },
                );
            }
            if (method === "DELETE") {
                sessions.delete(id);
                return respond({});
            }
            const input = body as { enabled: boolean } | CipherBox;
            if ("enabled" in input) {
                sessions.set(id, { enabled: false });
            } else {
                sessions.set(id, {
                    nonce: input.nonce,
                    ciphertext: input.ciphertext,
                });
            }
            return respond({});
        }
        if (path === "/entries" && method === "POST") {
            const input = body as {
                id: string;
                ciphertext: string;
                nonce: string;
            };
            const revision = 1;
            state.vault.entries.set(input.id, {
                id: input.id,
                revision,
                updatedAt: Date.now(),
                ciphertext: input.ciphertext,
                nonce: input.nonce,
            });
            return respond({
                entry: { id: input.id, revision, updatedAt: Date.now() },
                vaultRevision: state.vault.entries.size,
            });
        }
        if (path === "/entries/batch") {
            const ids = (body as { ids: string[] }).ids;
            return respond({
                entries: ids
                    .map((id) => state.vault?.entries.get(id))
                    .filter((entry) => !!entry),
                missing: [],
            });
        }
        if (path === "/settings") {
            // Mirrors `apps/worker/src/vault.ts`: the box is opaque and the
            // revision is what rejects a stale write.
            if (method === "GET")
                return respond({
                    box: state.vault.settings ?? null,
                    revision: state.vault.settings?.revision ?? 0,
                });
            const input = body as {
                ciphertext: string;
                nonce: string;
                baseRevision: number;
            };
            if (input.baseRevision !== (state.vault.settings?.revision ?? 0))
                return failure(
                    "SETTINGS_CONFLICT",
                    "Settings have changed elsewhere",
                    409,
                );
            state.vault.settings = {
                ciphertext: input.ciphertext,
                nonce: input.nonce,
                revision: input.baseRevision + 1,
            };
            return respond({ revision: state.vault.settings.revision });
        }
        return failure("NOT_FOUND", path, 404);
    };
}

export const entryOtp = {
    issuer: "Fixture",
    account: "fixture@test.invalid",
    secret: "JBSWY3DPEHPK3PXP",
    type: "totp" as const,
    digits: 6,
    period: 30,
    algorithm: "SHA1" as const,
};

/** Entries for a vault, sealed with the key that opens it. */
async function withEntry(vault: FakeVault, key: Uint8Array) {
    const id = crypto.randomUUID();
    const encrypted = await encryptEntry(
        {
            ...entryOtp,
            id,
            sourceId: "kv",
            syncWithEnte: false,
            syncState: "local-only",
            origin: "kv",
            createdAt: 1,
            updatedAt: 2,
        },
        vault.envelope.vaultId,
        1,
        key,
    );
    vault.entries.set(id, {
        id,
        revision: 1,
        updatedAt: Date.now(),
        ...encrypted,
    });
    return vault;
}

/**
 * A vault created by this version: no password anywhere, one entry, and its
 * master key already filed under the fixture's session secret.
 */
export async function seededVault() {
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    const vault = await withEntry(
        { envelope, entries: new Map(), providers: [] },
        key,
    );
    const keyRecord = await sealVaultKey(sessionSecret, envelope.vaultId, key);
    key.fill(0);
    return {
        vault,
        keyRecord,
        migrated: { vaultId: envelope.vaultId, migratedAt: 1 },
    };
}

/**
 * A vault created before the vault password was removed.
 *
 * Its envelope is sealed under `password` with Argon2id + XChaCha20, exactly
 * what the old version wrote, and there is no `vault:key` record — so the
 * status says `migrated: false` and only the password can open it once.
 */
export async function legacyVault(password: string) {
    const key = newVaultKey();
    const envelope = await legacyEnvelope(password, key);
    const vault = await withEntry(
        { envelope, entries: new Map(), providers: [] },
        key,
    );
    key.fill(0);
    return { vault, password };
}

/** The old wrap, rebuilt here because this version no longer writes it. */
export async function legacyEnvelope(password: string, key: Uint8Array) {
    const { deriveArgon2idKey, sealXChaCha } =
        await import("ente-base/crypto/xchacha");
    const vaultId = crypto.randomUUID();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const kdf = {
        algorithm: "argon2id" as const,
        salt: btoa(String.fromCharCode(...salt)),
        opsLimit: 2,
        memLimit: 32 * 1024 * 1024,
    };
    const kek = await deriveArgon2idKey(
        password,
        salt,
        kdf.opsLimit,
        kdf.memLimit,
    );
    try {
        const box = await sealXChaCha(
            key,
            JSON.stringify(["auth-workers:vault-key", vaultId, 1]),
            kek,
        );
        return { version: 1, vaultId, kdf, ...box } as VaultEnvelope;
    } finally {
        kek.fill(0);
    }
}

export const memoryStorage = () => {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
        clear: () => store.clear(),
        key: (index: number) => [...store.keys()][index] ?? null,
        get length() {
            return store.size;
        },
        raw: store,
    };
};
