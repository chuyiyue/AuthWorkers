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
import { failure, success } from "./response";
import {
    GuessError,
    deletePin,
    isDeviceName,
    isDeviceRegistration,
    isKeepPatch,
    isLockPolicyBody,
    pinWriteFields,
    readDevice,
    readLockPolicy,
    touchDevice,
    forgetUnlocks,
    readPin,
    runtimeFor,
    runtimeState,
    securitySnapshot,
    unlockContext,
    writeKeepState,
    writeLockPolicy,
    writePin,
} from "./vault-security";

const META_KEY = "vault:meta";
const sessionKey = (id: string) => `vault:source:${id}:session`;
const INDEX_KEY = "vault:index";
const entryKey = (id: string) => `vault:entry:${id}`;
const MAX_BODY_BYTES = 24 * 1024;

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
}

/** Only direct key operations are needed. */
export type VaultKV = Pick<KVNamespace, "get" | "put" | "delete">;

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
const conflict = (revision: number) =>
    new VaultError(
        409,
        "REVISION_CONFLICT",
        "Entry revision has changed",
        revision,
    );

async function readBody(request: Request): Promise<unknown> {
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
    const buffer = new Uint8Array(MAX_BODY_BYTES);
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
const validBox = (body: Record<string, unknown>) =>
    isBase64(body.ciphertext, 16, (MAX_CIPHERTEXT_LENGTH / 4) * 3) &&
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

/**
 * `PUT /vault/settings` body: one sealed blob plus the revision it replaces.
 * Only the box and the revision cross the wire; what is inside is the client's
 * business. The revision is what stops a stale tab from overwriting a newer
 * preference set, in the same way entry revisions do.
 */
function settingsBox(body: unknown): EncryptedSettings {
    if (!hasFields(body, "ciphertext", "nonce", "baseRevision")) throw invalid();
    if (
        !validBox({
            ciphertext: body.ciphertext,
            nonce: body.nonce,
        })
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
/* Envelope rewrap                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Swaps in a re-wrapped envelope after a password change.
 *
 * Entries are not touched: the data key is unchanged, only the key that wraps
 * it. The write is one record, so a failure leaves the old password working,
 * and `baseVaultId` makes a rewrap from a stale tab lose instead of silently
 * overwriting a newer one. PIN records are left alone: they wrap the data key,
 * which a password change does not touch, so a PIN keeps working and a forgotten
 * one is reset by the master password that just proved itself.
 */
async function rewrapResponse(
    kv: VaultKV,
    meta: VaultMeta | null,
    body: unknown,
) {
    if (
        !hasFields(body, "envelope", "baseVaultId") ||
        !isVaultEnvelope(body.envelope) ||
        !isVaultId(body.baseVaultId)
    )
        throw invalid();
    if (!meta) throw uninitialized();
    if (
        meta.envelope.vaultId !== body.baseVaultId ||
        body.envelope.vaultId !== body.baseVaultId
    )
        throw new VaultError(
            409,
            "ENVELOPE_CONFLICT",
            "The vault password was changed elsewhere",
        );
    const updated: VaultMeta = { ...meta, envelope: body.envelope };
    await kv.put(META_KEY, JSON.stringify(updated));
    return respond({ vaultId: body.envelope.vaultId });
}

export function createVaultHandler() {
    // KV has no CAS. This guard only covers concurrent writes in this isolate.
    let writing = false;

    async function route(
        request: Request,
        path: string,
        kv: VaultKV,
        session: VaultSession | undefined,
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
        const pinRoute = path === "/vault/pin";
        const securityRoute = path === "/vault/security";
        const unlockRoute = path === "/vault/unlock";
        const policyRoute = path === "/vault/lock-policy";
        const allowed =
            path === "/vault" || path === "/vault/status" || securityRoute
                ? ["GET"]
                : path === "/vault/meta" ||
                    path === "/vault/sources" ||
                    path === "/vault/envelope"
                  ? ["PATCH"]
                  : path === "/vault/settings"
                    ? ["GET", "PUT"]
                    : policyRoute
                      ? ["GET", "PATCH"]
                      : path === "/vault/init" ||
                          path === "/vault/entries" ||
                          path === "/vault/entries/batch"
                        ? ["POST"]
                        : pinRoute
                          ? ["POST", "PUT", "DELETE"]
                          : unlockRoute
                            ? ["GET", "POST", "PUT"]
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
                : await readBody(request);
        const mutate = method !== "GET" && path !== "/vault/entries/batch";
        if (mutate && writing)
            throw new VaultError(
                409,
                "VAULT_BUSY",
                "A vault write is in progress",
            );
        if (mutate) writing = true;
        try {
            const accountScoped =
                pinRoute ||
                securityRoute ||
                unlockRoute ||
                policyRoute;
            if (
                sourceId !== LOCAL_SOURCE_ID &&
                path !== "/vault" &&
                path !== "/vault/entries" &&
                path !== "/vault/entries/batch" &&
                path !== "/vault/envelope" &&
                !accountScoped &&
                !idMatch
            )
                throw invalid();
            const meta = await kv.get<VaultMeta>(META_KEY, "json");
            // The security routes answer before the initialization gate: a
            // locked browser still has to be told what KV knows, spend an
            // attempt and read the deadline, and a first-run deployment simply
            // has no vault yet.
            if (policyRoute) {
                if (method === "GET") {
                    const policy = await readLockPolicy(kv);
                    return respond({ policy });
                }
                // The client sends the record back inside `policy`, which is
                // also the shape the answer uses, so the stored record is
                // everything the settings screen round-trips unharmed.
                const next =
                    hasFields(body, "policy") && body.policy !== undefined
                        ? body.policy
                        : body;
                if (!isLockPolicyBody(next)) throw invalid();
                const policy = await writeLockPolicy(kv, next);
                return respond({ policy });
            }
            if (securityRoute) {
                const device =
                    new URL(request.url).searchParams.get("device") ?? "";
                if (!isDeviceName(device) || !meta) throw invalid();
                return respond(await securitySnapshot(kv, device));
            }
            if (unlockRoute) {
                if (!meta) throw uninitialized();
                if (method === "GET") {
                    // Whether an account name is one KV knows.
                    //
                    // The client asks this after the envelope has already
                    // opened under the typed password, which is what proves the
                    // password; this answer only decides whether a browser that
                    // could not be filed should be told "this password does not
                    // match the vault" instead of failing as a network error.
                    //
                    // It is not a secret: the name is an HMAC under the account
                    // key, so a caller holding the name already holds the
                    // password. It answers yes or no and nothing else — no row,
                    // no marker, no salt — so it cannot be used to enumerate
                    // browsers beyond the names a caller can already compute.
                    const device =
                        new URL(request.url).searchParams.get("device") ?? "";
                    if (!isDeviceName(device)) throw invalid();
                    return respond({ known: (await readDevice(kv, device)) !== undefined });
                }
                if (method === "PUT") {
                    // The keep patch is exactly `device` plus the flags the
                    // browser may write about itself, so `isKeepPatch` is the
                    // whole check.
                    if (!isKeepPatch(body)) throw invalid();
                    const device = body.device;
                    const existing = await readDevice(kv, device);
                    if (!existing)
                        throw new VaultError(
                            404,
                            "DEVICE_UNKNOWN",
                            "This browser has not unlocked the vault yet",
                        );
                    const state = await writeKeepState(kv, device, {
                        ...(body.unlocked !== undefined && {
                            unlocked: body.unlocked,
                        }),
                        ...(body.keep !== undefined && { keep: body.keep }),
                        ...(body.masterOnly !== undefined && {
                            masterOnly: body.masterOnly,
                        }),
                        ...(body.openedAt !== undefined && {
                            openedAt: body.openedAt,
                        }),
                    });
                    return respond(
                        runtimeState(
                            await readLockPolicy(kv),
                            state,
                        ),
                    );
                }
                if (request.headers.get("x-auth-workers-session") === "admin") {
                    // This header only says "this body is a registration". It is
                    // not proof of anything: the authorization is the `session`
                    // that `app.ts` verified before handing the request over, and
                    // a registration without one is refused here. The body
                    // carries the name and the marker the browser computed with
                    // the password it just proved, plus the sealed seed; KV files
                    // the row without ever seeing either secret.
                    if (!session)
                        throw new VaultError(
                            401,
                            "UNAUTHORIZED",
                            "Authentication required or invalid credentials",
                        );
                    if (!isDeviceRegistration(body)) throw invalid();
                    const registered = body;
                    const row = await touchDevice(kv, registered.account, {
                        device: registered.account,
                        marker: registered.marker,
                        torig: registered.torig,
                    });
                    return respond({
                        device: row,
                        runtime: await runtimeFor(kv, registered.account),
                    });
                }
                if (!hasFields(body, "device", "account")) throw invalid();
                // No session: the account proof is the device name itself, an
                // HMAC under the account key. An unknown name is refused with
                // the same answer as a wrong password.
                const { account, device } = body;
                if (
                    typeof account !== "string" ||
                    typeof device !== "string" ||
                    account !== device ||
                    !isDeviceName(account) ||
                    !(await readDevice(kv, account))
                )
                    throw new VaultError(
                        401,
                        "ACCOUNT_MISMATCH",
                        "This password does not match the vault",
                    );
                return respond(
                    await unlockContext(
                        kv,
                        account,
                        meta.envelope,
                        meta.envelope.vaultId,
                    ),
                );
            }
            if (pinRoute) {
                if (method === "POST") {
                    if (!hasFields(body, "device", "tag") || !isDeviceName(body.device) || !isBase64(body.tag, 32))
                        throw invalid();
                    return respond(await readPin(kv, body.device, body.tag));
                }
                if (method === "DELETE") {
                    if (!hasFields(body, "device", "name") || !isDeviceName(body.device) || !isDeviceName(body.name))
                        throw invalid();
                    return respond(await deletePin(kv, body.device, body.name));
                }
                if (!pinWriteFields(body)) throw invalid();
                if (!meta) throw uninitialized();
                return respond(
                    await writePin(
                        kv,
                        body.device,
                        body.name,
                        body.torig,
                        body.pin,
                    ),
                );
            }
            if (sessionMatch || allSessions) {
                if (allSessions) {
                    // Sign-out: the unlock records go with the session, so the
                    // next visit always starts with the master password. Device
                    // rows stay: they are the browser's identity, not a key.
                    const done = await forgetUnlocks(kv);
                    if (!done) throw unavailable();
                }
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
            if (path === "/vault/init") {
                if (
                    !hasFields(body, "envelope") ||
                    !isVaultEnvelope(body.envelope)
                )
                    throw invalid();
                if (meta)
                    throw new VaultError(
                        409,
                        "VAULT_ALREADY_INITIALIZED",
                        "Vault already exists",
                    );
                const index: VaultIndex = { vaultRevision: 0, entries: [] };
                const initial: VaultMeta = {
                    envelope: body.envelope,
                    schemaVersion: SCHEMA_VERSION,
                    createdAt: Date.now(),
                };
                // The meta record marks initialization complete.
                await kv.put(INDEX_KEY, JSON.stringify(index));
                await kv.put(META_KEY, JSON.stringify(initial));
                return respond(
                    { initialized: true, entryCount: 0, vaultRevision: 0 },
                    201,
                );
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
            if (path === "/vault/envelope") {
                return await rewrapResponse(kv, meta, body);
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
                        box: meta.settings
                            ? readableBox(meta.settings)
                            : null,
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
                await kv.put(META_KEY, JSON.stringify({ ...meta, settings: box }));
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
                if (!providers.some(({ id }) => id === provider.id)) {
                    const { indexKey } = sourceKeys(provider.id);
                    if (!(await kv.get(indexKey)))
                        await kv.put(
                            indexKey,
                            JSON.stringify({ vaultRevision: 0, entries: [] }),
                        );
                }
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
            const index = await kv.get<VaultIndex>(keys.indexKey, "json");
            if (!index) throw unavailable();

            if (path === "/vault/status")
                return respond({
                    initialized: true,
                    displayName: meta.displayName,
                    note: meta.note,
                    entryCount: index.entries.length,
                    vaultRevision: index.vaultRevision,
                });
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

    return async (
        request: Request,
        path: string,
        kv: VaultKV | undefined,
        session: VaultSession | undefined,
    ) => {
        try {
            if (!kv) throw unavailable();
            return await route(request, path, kv, session);
        } catch (error) {
            const issue =
                error instanceof VaultError
                    ? error
                    : error instanceof GuessError
                      ? new VaultError(
                            error.status,
                            error.code,
                            error.message,
                        )
                      : unavailable();
            const body = failure(issue.code, issue.message);
            const pin = error instanceof GuessError ? error : undefined;
            return Response.json(
                {
                    ...body,
                    error: {
                        ...body.error,
                        ...(issue.revision !== undefined && {
                            revision: issue.revision,
                        }),
                        ...(pin?.lockedUntil !== undefined && {
                            lockedUntil: pin.lockedUntil,
                        }),
                        ...(pin?.attemptsRemaining !== undefined && {
                            attemptsRemaining: pin.attemptsRemaining,
                        }),
                    },
                },
                {
                    status: issue.status,
                    ...(pin?.lockedUntil !== undefined && {
                        headers: {
                            "Retry-After": String(
                                Math.max(
                                    1,
                                    Math.ceil(
                                        (pin.lockedUntil - Date.now()) / 1000,
                                    ),
                                ),
                            ),
                        },
                    }),
                },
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
