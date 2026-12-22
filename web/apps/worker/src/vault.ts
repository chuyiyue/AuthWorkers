import {
    hasFields,
    isBase64,
    isIntegerIn,
    isSourceId,
    isVaultEnvelope,
    isVaultId,
    LOCAL_SOURCE_ID,
    MAX_BATCH,
    MAX_CIPHERTEXT_LENGTH,
    MAX_VAULT_DISPLAY_NAME_LENGTH,
    MAX_VAULT_NOTE_LENGTH,
    SCHEMA_VERSION,
    type CipherBox,
    type EncryptedEntry,
    type EnteProvider,
    type EntryRevision,
    type VaultEnvelope,
    type VaultIndex,
    type VaultMetadata,
} from "../../auth/src/services/auth-workers/vault/types";
import { sameOrigin } from "./login";
import { base64 } from "./password";
import { failure, success } from "./response";
import {
    isWrappedVaultKey,
    KEY_BYTES,
    KEY_MIGRATION_KEY,
    markMigrated,
    readVaultKey,
    sealVaultKey,
    WRAP_KEY,
    writeVaultKey,
} from "./vault-key";

const META_KEY = "vault:meta";
const SYNC_HISTORY_KEY = "vault:sync-history";
const sessionKey = (id: string) => `vault:source:${id}:session`;
const INDEX_KEY = "vault:index";
const entryKey = (id: string) => `vault:entry:${id}`;
const MAX_BODY_BYTES = 24 * 1024;
/** Room for up to 50 encrypted sync history entries with UTF-8 names. */
const SYNC_HISTORY_BODY_BYTES = 40 * 1024;
const MAX_SYNC_HISTORY_CIPHERTEXT_LENGTH = 32_768;
/** Short enough for a 32-byte key and a uuid, room for an envelope beside it. */
const KEY_BODY_BYTES = 4 * 1024;

/**
 * The account's UI preferences, encrypted with the vault key before they leave
 * the browser. The Worker can store the box but never read it, which is the
 * same rule the entries follow: nothing in a `vault:` key is plaintext except
 * the display name and note the user chose to keep readable.
 */
export interface EncryptedSettings extends CipherBox {
    revision: number;
}

interface VaultMeta extends VaultMetadata {
    providers?: EnteProvider[];
    envelope: VaultEnvelope;
    schemaVersion: typeof SCHEMA_VERSION;
    createdAt: number;
    settings?: EncryptedSettings;
    /**
     * Set only by a vault initialized after the vault password was removed:
     * its envelope wraps a key nobody outside KV can open, and the key that
     * actually opens the entries is the session-wrapped one. An older vault
     * has no `migrated` and is the input to the one-time migration.
     */
    migrated?: { at: number; by: "session" };
}

/** Only direct key operations are needed; `list` lets a rebuild find every key. */
export type VaultKV = Pick<KVNamespace, "get" | "put" | "delete"> & {
    list?: KVNamespace["list"];
};

/**
 * What the key routes seal with, taken from the deployment's own secrets.
 *
 * The wrapped master key is the one thing the Worker has to be able to open, so
 * the secret it is sealed with has to be the one the Worker already holds; the
 * previous value is a rotation fallback, never a second long-term key.
 */
export interface VaultKeySecrets {
    /** `SESSION_SECRET`: seals the key record and signs the session cookie. */
    current: string | undefined;
    /** `SESSION_SECRET_PREVIOUS`, while a rotation is being finished. */
    previous?: string | undefined;
}

/**
 * The administrator session `app.ts` already verified for this request.
 *
 * It is passed in rather than re-derived here so the vault route has one answer
 * to the question "is this caller signed in", and so a device registration can
 * name its proof instead of trusting a request header. `undefined` means the
 * request carried no valid session, which is what the registration branch
 * refuses.
 */
export interface VaultSession {
    username: string;
    expiresAt: string;
}

class VaultError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly revision?: number,
    ) {
        super(message);
    }
}

const invalid = () =>
    new VaultError(400, "INVALID_REQUEST", "Invalid vault request fields");
const uninitialized = () =>
    new VaultError(404, "VAULT_NOT_INITIALIZED", "Vault is not initialized");
const unavailable = () =>
    new VaultError(
        503,
        "VAULT_UNAVAILABLE",
        "Vault storage is temporarily unavailable",
    );
const metaDamaged = () =>
    new VaultError(
        503,
        "VAULT_META_DAMAGED",
        "Vault metadata is missing or damaged",
    );
const indexMissing = (source: string) =>
    source === LOCAL_SOURCE_ID
        ? new VaultError(
              503,
              "VAULT_INDEX_MISSING",
              "Vault index is missing or damaged",
          )
        : new VaultError(
              503,
              "VAULT_SOURCE_DAMAGED",
              "Vault source index is missing or damaged",
          );

async function readMeta(kv: VaultKV): Promise<VaultMeta | null> {
    const text = await kv.get(META_KEY);
    if (text === null || text === undefined) return null;
    try {
        const value = JSON.parse(text) as VaultMeta;
        if (typeof value !== "object" || value === null || Array.isArray(value))
            throw new Error("Invalid vault metadata");
        return value;
    } catch {
        throw metaDamaged();
    }
}

async function readIndex(
    kv: VaultKV,
    key: string,
): Promise<VaultIndex | undefined> {
    const text = await kv.get(key);
    if (text === null || text === undefined) return undefined;
    try {
        const value = JSON.parse(text) as VaultIndex;
        if (
            typeof value !== "object" ||
            value === null ||
            Array.isArray(value) ||
            typeof value.vaultRevision !== "number" ||
            !Array.isArray(value.entries) ||
            !value.entries.every(
                (entry) =>
                    typeof entry?.id === "string" &&
                    typeof entry?.revision === "number",
            )
        )
            return undefined;
        return value;
    } catch {
        return undefined;
    }
}

async function safeJson<T>(kv: VaultKV, key: string): Promise<T | null> {
    try {
        const text = await kv.get(key);
        if (text === null || text === undefined) return null;
        return JSON.parse(text) as T;
    } catch {
        return null;
    }
}

function keyHealth(meta: VaultMeta, raw: unknown) {
    const present = raw !== null && raw !== undefined;
    if (!present) return meta.migrated === undefined;
    if (!isWrappedVaultKey(raw)) return false;
    return meta.envelope?.vaultId === raw.vaultId;
}

/**
 * Deletes every key of this deployment's vault, after an explicit confirmation.
 *
 * This is the recovery path when the vault key is lost, unreadable or no longer
 * matches the metadata: deleting a broken vault is the only way back, and the
 * one thing this must never do is delete anything outside `vault:`. KV can list
 * by prefix, so production removes every vault key; a minimal KV according to
 * the `VaultKV` interface still gets the known keys and partitions removed.
 */
async function resetVault(kv: VaultKV) {
    const names = new Set<string>([
        META_KEY,
        INDEX_KEY,
        WRAP_KEY,
        SYNC_HISTORY_KEY,
    ]);
    const meta = await safeJson<VaultMeta>(kv, META_KEY);
    if (meta) {
        const vaultId = meta.envelope?.vaultId;
        if (typeof vaultId === "string") names.add(KEY_MIGRATION_KEY(vaultId));
        for (const provider of meta.providers ?? []) {
            if (typeof provider?.id === "string") {
                names.add(`vault:source:${provider.id}:index`);
                names.add(sessionKey(provider.id));
            }
        }
    }
    if (typeof kv.list === "function") {
        let cursor: string | undefined;
        do {
            const page = await kv.list({ prefix: "vault:", cursor });
            for (const key of page.keys) names.add(key.name);
            cursor = page.list_complete ? undefined : page.cursor;
        } while (cursor);
        for (const name of names) await kv.delete(name);
    } else {
        const collect = async (
            indexKey: string,
            entryKeyOf: (id: string) => string,
        ) => {
            const index = await safeJson<VaultIndex>(kv, indexKey);
            for (const entry of index?.entries ?? []) {
                if (typeof entry?.id === "string")
                    names.add(entryKeyOf(entry.id));
            }
        };
        await collect(INDEX_KEY, entryKey);
        for (const provider of meta?.providers ?? []) {
            if (typeof provider?.id === "string") {
                await collect(
                    `vault:source:${provider.id}:index`,
                    (id) => `vault:source:${provider.id}:entry:${id}`,
                );
            }
        }
        for (const name of names) await kv.delete(name);
    }
    return names.size;
}
const conflict = (revision: number) =>
    new VaultError(
        409,
        "REVISION_CONFLICT",
        "Entry revision has changed",
        revision,
    );

async function readBody(
    request: Request,
    limit = MAX_BODY_BYTES,
): Promise<unknown> {
    if (
        request.headers
            .get("Content-Type")
            ?.split(";")[0]
            ?.trim()
            .toLowerCase() !== "application/json"
    ) {
        throw new VaultError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "Expected application/json",
        );
    }
    const reader = request.body?.getReader();
    if (!reader) throw invalid();
    const buffer = new Uint8Array(limit);
    let offset = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (offset + value.byteLength > buffer.length) {
                void reader.cancel().catch(() => undefined);
                throw new VaultError(
                    413,
                    "BODY_TOO_LARGE",
                    "Vault request is too large",
                );
            }
            buffer.set(value, offset);
            offset += value.byteLength;
        }
        return JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(
                buffer.subarray(0, offset),
            ),
        ) as unknown;
    } catch (error) {
        if (error instanceof VaultError) throw error;
        throw invalid();
    }
}

const respond = (data: unknown, status = 200) =>
    Response.json(success(data), { status });
const validBox = (
    body: Record<string, unknown>,
    maxCiphertextLength = MAX_CIPHERTEXT_LENGTH,
) =>
    isBase64(body.ciphertext, 16, (maxCiphertextLength / 4) * 3) &&
    isBase64(body.nonce, 24);

function metadataPatch(body: unknown): VaultMetadata {
    if (
        !hasFields(body, "displayName", "note") &&
        !hasFields(body, "displayName") &&
        !hasFields(body, "note")
    )
        throw invalid();

    const patch: VaultMetadata = {};
    if (Object.hasOwn(body, "displayName")) {
        const { displayName } = body;
        if (
            typeof displayName !== "string" ||
            displayName.length > MAX_VAULT_DISPLAY_NAME_LENGTH
        )
            throw invalid();
        patch.displayName = displayName;
    }
    if (Object.hasOwn(body, "note")) {
        const { note } = body;
        if (typeof note !== "string" || note.length > MAX_VAULT_NOTE_LENGTH)
            throw invalid();
        patch.note = note;
    }
    return patch;
}

function revisionBox(
    body: unknown,
    maxCiphertextLength = MAX_CIPHERTEXT_LENGTH,
): EncryptedSettings {
    if (!hasFields(body, "ciphertext", "nonce", "baseRevision"))
        throw invalid();
    if (
        !validBox(
            { ciphertext: body.ciphertext, nonce: body.nonce },
            maxCiphertextLength,
        )
    )
        throw invalid();
    const { ciphertext, nonce, baseRevision } = body;
    if (
        typeof ciphertext !== "string" ||
        typeof nonce !== "string" ||
        typeof baseRevision !== "number" ||
        !Number.isSafeInteger(baseRevision) ||
        baseRevision < 0
    )
        throw invalid();
    return { ciphertext, nonce, revision: baseRevision + 1 };
}

/**
 * `PUT /vault/settings` body: one sealed blob plus the revision it replaces.
 * Only the box and the revision cross the wire; what is inside is the client's
 * business. The revision is what stops a stale tab from overwriting a newer
 * preference set, in the same way entry revisions do.
 */
function settingsBox(body: unknown): EncryptedSettings {
    return revisionBox(body, MAX_CIPHERTEXT_LENGTH);
}

/**
 * `PUT /vault/sync-history` body: same sealed box + revision envelope as
 * settings, stored under its own `vault:sync-history` key so history updates
 * never rewrite `vault:meta`.
 */
function syncHistoryBox(body: unknown): EncryptedSettings {
    return revisionBox(body, MAX_SYNC_HISTORY_CIPHERTEXT_LENGTH);
}

async function readSyncHistoryRecord(
    kv: VaultKV,
): Promise<EncryptedSettings | null> {
    const text = await kv.get(SYNC_HISTORY_KEY);
    if (text === null || text === undefined) return null;
    try {
        const value = JSON.parse(text) as unknown;
        if (
            !hasFields(value, "ciphertext", "nonce", "revision") ||
            !validBox(value, MAX_SYNC_HISTORY_CIPHERTEXT_LENGTH) ||
            typeof value.revision !== "number" ||
            !Number.isSafeInteger(value.revision) ||
            value.revision < 1
        )
            throw new Error("Invalid sync history record");
        return value as unknown as EncryptedSettings;
    } catch {
        throw new VaultError(
            503,
            "VAULT_SYNC_HISTORY_DAMAGED",
            "Vault sync history is damaged",
        );
    }
}

/** The box fields only: the revision is metadata, not part of the ciphertext. */
const readableBox = ({ ciphertext, nonce }: EncryptedSettings): CipherBox => ({
    ciphertext,
    nonce,
});

function sourceKeys(sourceId: string) {
    const prefix =
        sourceId === LOCAL_SOURCE_ID ? "vault" : `vault:source:${sourceId}`;
    return {
        indexKey: sourceId === LOCAL_SOURCE_ID ? INDEX_KEY : `${prefix}:index`,
        entryKey:
            sourceId === LOCAL_SOURCE_ID
                ? entryKey
                : (id: string) => `${prefix}:entry:${id}`,
    };
}

async function batch(
    kv: VaultKV,
    index: VaultIndex,
    ids: string[],
    entryKey: (id: string) => string,
) {
    const indexed = new Map(index.entries.map((entry) => [entry.id, entry]));
    const entries: EncryptedEntry[] = [];
    const missing: string[] = [];
    // Bulk direct reads keep a 500-entry batch within the subrequest budget.
    for (let offset = 0; offset < ids.length; offset += 100) {
        const page = ids.slice(offset, offset + 100);
        const keys = page.filter((id) => indexed.has(id)).map(entryKey);
        const records = keys.length
            ? await kv.get<Omit<EncryptedEntry, "id">>(keys, "json")
            : new Map();
        for (const id of page) {
            const record = records.get(entryKey(id));
            const metadata = indexed.get(id);
            if (
                !record ||
                !metadata ||
                record.revision !== metadata.revision ||
                record.updatedAt !== metadata.updatedAt
            ) {
                missing.push(id);
            } else {
                entries.push({ id, ...record });
            }
        }
    }
    return respond({ entries, missing });
}

/* -------------------------------------------------------------------------- */
/* The wrapped master key                                                     */
/* -------------------------------------------------------------------------- */

/**
 * What the client sends to hand the Worker a key it just unwrapped, plus the
 * key at all. Two bodies, one shape each, so neither can be sent by accident.
 */
interface KeyWriteBody {
    key: string;
    vaultId: string;
    /** Only the one-time migration sends the old envelope and the new wrap. */
    envelope?: VaultEnvelope;
    wrap?: { ciphertext: string; nonce: string };
}

const UNREADABLE = "The vault key cannot be read with this deployment's secret";

/**
 * The key record and the vault it belongs to.
 *
 * `unreadable` is a 503, not a 401: the session is valid, the record exists and
 * the secret that should open it does not, and asking the user to sign in again
 * would not change that.
 */
async function readKey(
    kv: VaultKV,
    secrets: VaultKeySecrets,
    vaultId: string | undefined,
) {
    const stored = await readVaultKey(kv, secrets.current, secrets.previous);
    if (stored === "unreadable")
        throw new VaultError(503, "VAULT_KEY_UNREADABLE", UNREADABLE);
    if (stored && vaultId !== undefined && stored.record.vaultId !== vaultId) {
        stored.key.fill(0);
        throw new VaultError(
            409,
            "VAULT_KEY_CONFLICT",
            "The stored vault key belongs to another vault",
        );
    }
    return stored;
}

/**
 * Hands the master key to a valid administrator session.
 *
 * This is the whole unlock path now: no vault password, no PIN, no lock policy.
 * The route runs only after `app.ts` proved a session, so the account password
 * remains the single gate, and the answer is the key in the clear for the tab to
 * use in memory — it is never written to the browser's storage.
 *
 * A record sealed with the previous secret is re-wrapped here, on the first
 * successful read after a rotation, so `SESSION_SECRET` can be changed once
 * more without losing the vault.
 */
async function keyResponse(kv: VaultKV, secrets: VaultKeySecrets) {
    const stored = await readKey(kv, secrets, undefined);
    if (!stored)
        throw new VaultError(
            404,
            "VAULT_KEY_MISSING",
            "This vault has not been migrated to account sign-in yet",
        );
    try {
        if (stored.legacySecret && secrets.current) {
            await writeVaultKey(
                kv,
                await sealVaultKey(
                    secrets.current,
                    stored.record.vaultId,
                    stored.key,
                ),
            );
        }
        return respond({
            vaultId: stored.record.vaultId,
            key: base64(stored.key),
        });
    } finally {
        stored.key.fill(0);
    }
}

function keyWriteBody(body: unknown): KeyWriteBody {
    if (typeof body !== "object" || body === null || Array.isArray(body))
        throw invalid();
    const value = body as Record<string, unknown>;
    const fields = Object.keys(value).sort().join(",");
    const key = value.key;
    const vaultId = value.vaultId;
    if (typeof key !== "string" || typeof vaultId !== "string") throw invalid();
    const bytes = keyBytes(key);
    if (!bytes || !isVaultId(vaultId)) throw invalid();
    if (fields === "key,vaultId") return { key, vaultId };
    if (
        fields === "envelope,key,vaultId,wrap" &&
        isVaultEnvelope(value.envelope) &&
        value.envelope.vaultId === vaultId &&
        hasFields(value.wrap, "ciphertext", "nonce") &&
        isBase64(value.wrap.ciphertext, 48) &&
        isBase64(value.wrap.nonce, 24)
    ) {
        return {
            key,
            vaultId,
            envelope: value.envelope,
            wrap: value.wrap as KeyWriteBody["wrap"],
        };
    }
    throw invalid();
}

const keyBytes = (value: string) => {
    try {
        const bytes = Uint8Array.from(atob(value), (char) =>
            char.charCodeAt(0),
        );
        return bytes.length === KEY_BYTES && base64(bytes) === value
            ? bytes
            : undefined;
    } catch {
        return undefined;
    }
};

const sameKey = (a: Uint8Array, b: Uint8Array) => {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
    return diff === 0;
};

/**
 * Files the master key under the account sign-in.
 *
 * Two calls use it, and both are a *proposal* the Worker checks rather than a
 * claim it trusts:
 *
 * - a new vault (no meta yet) — the key is filed and the vault's envelope is
 *   written in the same request, so the entries exist only once a key that
 *   opens them exists;
 * - the one-time migration of an old vault — the client proved the old money by
 *   unwrapping the envelope, and the Worker re-checks that here: the envelope it
 *   stores is the client's new random-password wrap, the key is filed, and the
 *   old wrapper stays until the marker below is written.
 *
 * Re-posting the same key is how a retry after a half-finished migration
 * succeeds: it is idempotent when the key matches, and a 409 when it does not, so
 * a second tab cannot replace the key under an open vault.
 */
async function storeKey(
    body: unknown,
    kv: VaultKV,
    secrets: VaultKeySecrets,
    meta: VaultMeta | null,
) {
    if (!secrets.current)
        throw new VaultError(
            503,
            "VAULT_KEY_UNAVAILABLE",
            "This deployment has no session secret to wrap the vault key with",
        );
    const request = keyWriteBody(body);
    const key = keyBytes(request.key)!;
    const creating = meta === null;
    try {
        if (creating) {
            if (!request.envelope || !request.wrap)
                throw new VaultError(
                    400,
                    "INVALID_REQUEST",
                    "A new vault needs its envelope",
                );
        } else {
            if (meta.migrated)
                throw new VaultError(
                    409,
                    "VAULT_ALREADY_MIGRATED",
                    "This vault already opens with the account sign-in",
                );
            if (
                !request.envelope ||
                !request.wrap ||
                meta.envelope.vaultId !== request.vaultId
            )
                throw new VaultError(
                    409,
                    "ENVELOPE_CONFLICT",
                    "The vault changed while the migration was running",
                );
        }
        const existing = await readKey(kv, secrets, request.vaultId);
        if (existing) {
            const matches = sameKey(existing.key, key);
            existing.key.fill(0);
            if (!matches)
                throw new VaultError(
                    409,
                    "VAULT_KEY_EXISTS",
                    "A different vault key is already stored",
                );
            return respond({ vaultId: request.vaultId, migrated: true });
        }
        const record = await sealVaultKey(
            secrets.current,
            request.vaultId,
            key,
        );
        if (creating) {
            // The marker and the key are written before the meta that makes the
            // vault visible, so a reader never sees an initialized vault it has
            // no key for.
            await markMigrated(kv, request.vaultId);
            await kv.put(
                INDEX_KEY,
                JSON.stringify({
                    vaultRevision: 0,
                    entries: [],
                } satisfies VaultIndex),
            );
            await writeVaultKey(kv, record);
            const initial: VaultMeta = {
                envelope: request.envelope!,
                schemaVersion: SCHEMA_VERSION,
                createdAt: Date.now(),
                migrated: { at: Date.now(), by: "session" },
            };
            await kv.put(META_KEY, JSON.stringify(initial));
            return respond({ vaultId: request.vaultId, migrated: true }, 201);
        }
        // Migration, in the one order that has no dead end: the new envelope,
        // then the key, then the marker. Each step is idempotent, so a failure
        // at any of them is fixed by running the migration again, and the old
        // envelope is the last thing replaced — the entries can always still be
        // opened by the password the user just typed.
        await kv.put(
            META_KEY,
            JSON.stringify({ ...meta, envelope: request.envelope! }),
        );
        await writeVaultKey(kv, record);
        await kv.put(
            META_KEY,
            JSON.stringify({
                ...meta,
                envelope: request.envelope!,
                migrated: { at: Date.now(), by: "session" },
            }),
        );
        await markMigrated(kv, request.vaultId);
        return respond({ vaultId: request.vaultId, migrated: true });
    } finally {
        key.fill(0);
    }
}

export function createVaultHandler() {
    // KV has no CAS. This guard only covers concurrent writes in this isolate.
    let writing = false;

    async function route(
        request: Request,
        path: string,
        kv: VaultKV,
        secrets: VaultKeySecrets,
    ) {
        const { method } = request;
        const sourceId =
            new URL(request.url).searchParams.get("sourceId") ??
            LOCAL_SOURCE_ID;
        if (!isSourceId(sourceId)) throw invalid();
        const keys = sourceKeys(sourceId);
        const idMatch = /^\/vault\/entries\/([^/]+)$/.exec(path);
        const sessionMatch = /^\/vault\/sources\/([^/]+)\/session$/.exec(path);
        const allSessions = path === "/vault/sessions";
        const keyRoute = path === "/vault/key";
        const allowed =
            path === "/vault" || path === "/vault/status"
                ? ["GET"]
                : path === "/vault/reset"
                  ? ["POST"]
                  : path === "/vault/meta" || path === "/vault/sources"
                    ? ["PATCH"]
                    : path === "/vault/settings" ||
                        path === "/vault/sync-history"
                      ? ["GET", "PUT"]
                      : keyRoute
                        ? ["GET", "POST"]
                        : path === "/vault/entries" ||
                            path === "/vault/entries/batch"
                          ? ["POST"]
                          : sessionMatch
                            ? ["GET", "PUT", "DELETE"]
                            : allSessions
                              ? ["DELETE"]
                              : idMatch
                                ? ["PUT", "DELETE"]
                                : undefined;
        if (!allowed)
            throw new VaultError(404, "NOT_FOUND", "Unknown vault API route");
        if (!allowed.includes(method)) {
            return Response.json(
                failure("METHOD_NOT_ALLOWED", "Unsupported vault method"),
                { status: 405, headers: { Allow: allowed.join(", ") } },
            );
        }
        if (
            (method !== "GET" ||
                (sessionMatch && request.headers.has("Origin"))) &&
            !sameOrigin(request)
        ) {
            throw new VaultError(
                403,
                "FORBIDDEN",
                "Same-origin request required",
            );
        }
        const body =
            method === "GET" ||
            (method === "DELETE" && (sessionMatch || allSessions))
                ? undefined
                : await readBody(
                      request,
                      path === "/vault/key"
                          ? KEY_BODY_BYTES
                          : path === "/vault/sync-history"
                            ? SYNC_HISTORY_BODY_BYTES
                            : MAX_BODY_BYTES,
                  );
        const mutate = method !== "GET" && path !== "/vault/entries/batch";
        if (mutate && writing)
            throw new VaultError(
                409,
                "VAULT_BUSY",
                "A vault write is in progress",
            );
        if (mutate) writing = true;
        try {
            // Reset runs before any metadata read: recovering a vault whose meta
            // is missing or damaged is exactly what this route is for.
            if (path === "/vault/reset") {
                if (!hasFields(body, "confirm") || body.confirm !== true)
                    throw invalid();
                return respond({ removed: await resetVault(kv) });
            }
            if (
                sourceId !== LOCAL_SOURCE_ID &&
                path !== "/vault" &&
                path !== "/vault/entries" &&
                path !== "/vault/entries/batch" &&
                !idMatch
            )
                throw invalid();
            const meta = await readMeta(kv);
            // The key routes answer before the initialization gate: the key is
            // what decides whether a vault can be opened at all, and a first-run
            // deployment has no meta until the very request that creates it.
            if (keyRoute) {
                if (method === "GET") return await keyResponse(kv, secrets);
                return await storeKey(body, kv, secrets, meta);
            }
            if (sessionMatch || allSessions) {
                const ids = (meta?.providers ?? []).map(({ id }) => id);
                const remove = async (id: string) => {
                    const key = sessionKey(id);
                    const record = await kv.get<{ enabled: false } | CipherBox>(
                        key,
                        "json",
                    );
                    if (!record || "ciphertext" in record) await kv.delete(key);
                };
                if (allSessions) {
                    const results = await Promise.allSettled(ids.map(remove));
                    if (results.some(({ status }) => status === "rejected"))
                        throw unavailable();
                    return respond({});
                }
                const id = sessionMatch![1]!;
                if (!isVaultId(id) || !ids.includes(id))
                    throw new VaultError(
                        404,
                        "SOURCE_NOT_FOUND",
                        "Vault source not found",
                    );
                const key = sessionKey(id);
                if (method === "GET") {
                    const record = await kv.get<{ enabled: false } | CipherBox>(
                        key,
                        "json",
                    );
                    return respond(
                        record && "enabled" in record
                            ? { enabled: false, box: null }
                            : { enabled: true, box: record },
                    );
                }
                if (method === "DELETE") {
                    await remove(id);
                } else if (
                    hasFields(body, "enabled") &&
                    typeof body.enabled === "boolean"
                ) {
                    if (body.enabled) {
                        const record = await kv.get<
                            { enabled: false } | CipherBox
                        >(key, "json");
                        if (record && "enabled" in record) await kv.delete(key);
                    } else {
                        await kv.put(key, JSON.stringify({ enabled: false }));
                    }
                } else {
                    const enabling =
                        hasFields(body, "enabled", "nonce", "ciphertext") &&
                        body.enabled === true;
                    if (
                        (!enabling &&
                            !hasFields(body, "nonce", "ciphertext")) ||
                        !validBox(body)
                    )
                        throw invalid();
                    if (!enabling) {
                        const record = await kv.get<
                            { enabled: false } | CipherBox
                        >(key, "json");
                        if (record && "enabled" in record)
                            throw new VaultError(
                                409,
                                "SESSION_SYNC_DISABLED",
                                "Ente session sync is disabled",
                            );
                    }
                    await kv.put(
                        key,
                        JSON.stringify({
                            nonce: body.nonce,
                            ciphertext: body.ciphertext,
                        }),
                    );
                }
                return respond({});
            }
            if (!meta) {
                if (path === "/vault/status")
                    return respond({
                        initialized: false,
                        entryCount: 0,
                        vaultRevision: 0,
                    });
                throw uninitialized();
            }
            if (path === "/vault/status") {
                const index = await readIndex(kv, keys.indexKey);
                const rawKey = await safeJson<unknown>(kv, WRAP_KEY);
                return respond({
                    initialized: true,
                    displayName: meta.displayName,
                    note: meta.note,
                    entryCount: index?.entries.length ?? 0,
                    vaultRevision: index?.vaultRevision ?? 0,
                    // An old vault has an envelope and no key record: its
                    // master key is still sealed under the vault password it
                    // was created with, which is what the one-time migration
                    // asks for. A filed key record also proves migration even
                    // if the marker write was interrupted.
                    migrated:
                        meta.migrated !== undefined ||
                        (await kv.get(WRAP_KEY)) !== null,
                    // A damaged index, envelope or key record still reports the
                    // vault as initialized so the client can offer its recovery
                    // entry instead of calling the whole status unreadable.
                    ...(!index ||
                    !isVaultEnvelope(meta.envelope) ||
                    !keyHealth(meta, rawKey)
                        ? { damaged: true }
                        : {}),
                });
            }
            if (path === "/vault/meta") {
                const updated = { ...meta, ...metadataPatch(body) };
                await kv.put(META_KEY, JSON.stringify(updated));
                return respond({
                    displayName: updated.displayName,
                    note: updated.note,
                });
            }

            if (path === "/vault/settings") {
                if (method === "GET")
                    return respond({
                        box: meta.settings ? readableBox(meta.settings) : null,
                        revision: meta.settings?.revision ?? 0,
                    });
                const box = settingsBox(body);
                if (box.revision !== (meta.settings?.revision ?? 0) + 1)
                    throw new VaultError(
                        409,
                        "SETTINGS_CONFLICT",
                        "Settings have changed elsewhere",
                        meta.settings?.revision ?? 0,
                    );
                await kv.put(
                    META_KEY,
                    JSON.stringify({ ...meta, settings: box }),
                );
                return respond({ revision: box.revision });
            }

            if (path === "/vault/sync-history") {
                const current = await readSyncHistoryRecord(kv);
                if (method === "GET")
                    return respond({
                        box: current ? readableBox(current) : null,
                        revision: current?.revision ?? 0,
                    });
                const box = syncHistoryBox(body);
                const currentRevision = current?.revision ?? 0;
                if (box.revision !== currentRevision + 1)
                    throw new VaultError(
                        409,
                        "SYNC_HISTORY_CONFLICT",
                        "Sync history has changed elsewhere",
                        currentRevision,
                    );
                await kv.put(SYNC_HISTORY_KEY, JSON.stringify(box));
                return respond({ revision: box.revision });
            }

            if (path === "/vault/sources") {
                // `mode` is optional on the wire: a client that predates the
                // field sends a name only, and leaving it off preserves the
                // stored mode instead of silently resetting it to mirror.
                const sourceBody: Record<string, unknown> =
                    typeof body === "object" && body !== null
                        ? (body as Record<string, unknown>)
                        : {};
                const optionalFields = ["note", "icon", "mode"] as const;
                const present = optionalFields.filter((key) =>
                    Object.hasOwn(sourceBody, key),
                );
                if (
                    Object.keys(sourceBody).length !== 2 + present.length ||
                    !Object.hasOwn(sourceBody, "id") ||
                    !Object.hasOwn(sourceBody, "displayName") ||
                    !isVaultId(sourceBody.id) ||
                    (sourceBody.icon !== undefined &&
                        (typeof sourceBody.icon !== "string" ||
                            sourceBody.icon.length > 100)) ||
                    (sourceBody.mode !== undefined &&
                        sourceBody.mode !== "display" &&
                        sourceBody.mode !== "mirror")
                )
                    throw invalid();
                const labels = metadataPatch(
                    Object.hasOwn(sourceBody, "note")
                        ? {
                              displayName: sourceBody.displayName,
                              note: sourceBody.note,
                          }
                        : { displayName: sourceBody.displayName },
                );
                const existing = meta.providers?.find(
                    ({ id }) => id === sourceBody.id,
                );
                const provider: EnteProvider = {
                    id: sourceBody.id,
                    type: "ente",
                    displayName: labels.displayName!,
                    note: labels.note,
                    icon: sourceBody.icon as string | undefined,
                    // Stored mode wins unless this request changes it; a
                    // source written before the field existed reads as mirror.
                    mode:
                        (sourceBody.mode as EnteProvider["mode"] | undefined) ??
                        existing?.mode ??
                        "mirror",
                };
                const providers = meta.providers ?? [];
                const { indexKey } = sourceKeys(provider.id);
                // Always make sure the partition index exists. A re-bind after
                // the KV data was cleared can replace a provider row whose
                // index went with it; leaving the index missing would make the
                // whole vault fail to open when the client reads partitions.
                if (!(await kv.get(indexKey)))
                    await kv.put(
                        indexKey,
                        JSON.stringify({ vaultRevision: 0, entries: [] }),
                    );
                await kv.put(
                    META_KEY,
                    JSON.stringify({
                        ...meta,
                        providers: [
                            ...providers.filter(({ id }) => id !== provider.id),
                            provider,
                        ],
                    }),
                );
                return respond(provider);
            }
            if (
                sourceId !== LOCAL_SOURCE_ID &&
                !meta.providers?.some(({ id }) => id === sourceId)
            )
                throw new VaultError(
                    404,
                    "SOURCE_NOT_FOUND",
                    "Vault source not found",
                );
            const index = await readIndex(kv, keys.indexKey);
            if (!index) throw indexMissing(sourceId);

            if (path === "/vault")
                return respond({
                    providers: meta.providers,
                    envelope: meta.envelope,
                    displayName: meta.displayName,
                    note: meta.note,
                    index,
                    vaultRevision: index.vaultRevision,
                });
            if (path === "/vault/entries/batch") {
                if (
                    !hasFields(body, "ids") ||
                    !Array.isArray(body.ids) ||
                    body.ids.length > MAX_BATCH ||
                    !body.ids.every(isVaultId) ||
                    new Set(body.ids).size !== body.ids.length
                )
                    throw invalid();
                return await batch(kv, index, body.ids, keys.entryKey);
            }

            return await writeEntry(
                kv,
                method,
                idMatch?.[1],
                body,
                index,
                keys,
            );
        } finally {
            if (mutate) writing = false;
        }
    }

    /**
     * The route entry `app.ts` calls. The administrator session is still an
     * argument because it is what gets the request this far — `app.ts` answers
     * 401 before dispatching — but the vault itself has no per-request use for
     * it any more, so it is accepted and not read.
     */
    return async (
        request: Request,
        path: string,
        kv: VaultKV | undefined,
        _session: VaultSession | undefined,
        secrets: VaultKeySecrets = { current: undefined },
    ) => {
        try {
            if (!kv) throw unavailable();
            return await route(request, path, kv, secrets);
        } catch (error) {
            const issue = error instanceof VaultError ? error : unavailable();
            const body = failure(issue.code, issue.message);
            return Response.json(
                {
                    ...body,
                    error: {
                        ...body.error,
                        ...(issue.revision !== undefined && {
                            revision: issue.revision,
                        }),
                    },
                },
                { status: issue.status },
            );
        }
    };
}

async function writeEntry(
    kv: VaultKV,
    method: string,
    pathId: string | undefined,
    body: unknown,
    index: VaultIndex,
    { indexKey, entryKey }: ReturnType<typeof sourceKeys>,
) {
    const creating = method === "POST";
    const deleting = method === "DELETE";
    const fields = creating
        ? ["id", "ciphertext", "nonce"]
        : deleting
          ? ["baseRevision"]
          : ["ciphertext", "nonce", "baseRevision"];
    if (!hasFields(body, ...fields) || (!deleting && !validBox(body)))
        throw invalid();
    const id = creating ? body.id : pathId;
    if (
        !isVaultId(id) ||
        (!creating &&
            !isIntegerIn(body.baseRevision, 1, Number.MAX_SAFE_INTEGER - 1))
    ) {
        throw invalid();
    }
    const current = index.entries.find((entry) => entry.id === id);
    if (creating && current)
        throw new VaultError(
            409,
            "ENTRY_EXISTS",
            "Vault entry already exists",
            current.revision,
        );
    if (!creating && !current)
        throw new VaultError(404, "ENTRY_NOT_FOUND", "Vault entry not found");
    if (current && current.revision !== body.baseRevision)
        throw conflict(current.revision);

    const vaultRevision = index.vaultRevision + 1;
    const entries = index.entries.filter((entry) => entry.id !== id);
    const saveIndex = () =>
        kv.put(indexKey, JSON.stringify({ vaultRevision, entries }));
    if (deleting) {
        await saveIndex();
        await kv.delete(entryKey(id));
        return respond({ vaultRevision });
    }

    const revision = (current?.revision ?? 0) + 1;
    const updatedAt = Date.now();
    const entry: EntryRevision = { id, revision, updatedAt };
    const previous = current ? await kv.get(entryKey(id)) : null;
    await kv.put(
        entryKey(id),
        JSON.stringify({
            ciphertext: body.ciphertext,
            nonce: body.nonce,
            revision,
            updatedAt,
        }),
    );
    entries.push(entry);
    try {
        await saveIndex();
    } catch (error) {
        // Best effort only. KV can throttle the rollback or return stale data.
        if (previous !== null) await kv.put(entryKey(id), previous);
        else if (!current) await kv.delete(entryKey(id));
        throw error;
    }
    return respond({ entry, vaultRevision }, creating ? 201 : 200);
}
