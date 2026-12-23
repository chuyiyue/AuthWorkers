import { LOCAL_SOURCE_ID } from "../../auth/src/services/auth-workers/vault/types";
import {
    appendAudit,
    createCredential,
    credentialView,
    EXPIRY_DAYS_MAX,
    forgetLastUsed,
    McpStoreError,
    NAME_MAX_LENGTH,
    normalizeTags,
    parseGrants,
    readAudit,
    readConfig,
    readCredentials,
    readLastUsed,
    viewCredential,
    writeConfig,
    writeCredentials,
    type McpCredential,
    type McpGrant,
} from "./mcp-store";
import {
    listEntries,
    readSourceNaming,
    readVaultSources,
    type SourceLabel,
} from "./mcp-vault";
import { failure, success } from "./response";
import { isWrappedVaultKey, readVaultKey } from "./vault-key";
import type { VaultKV, VaultKeySecrets } from "./vault";

/**
 * `/api/v1/mcp` — the administrator's side of MCP: the switch, the credentials
 * and the audit log.
 *
 * It runs behind the same proof as every other admin route (`app.ts` answers 401
 * before dispatching, `sameOrigin` guards the writes), and it is the only place
 * a token is ever produced. That token appears in the response to
 * `POST /api/v1/mcp/credentials` and nowhere else: not in the list response, not
 * in the audit log, not in KV — KV holds only its SHA-256.
 *
 * The source and tag inventory is computed here, server-side, because only the
 * Worker can: tags live inside encrypted entries. The admin may read the whole
 * vault anyway (a signed-in tab is handed the master key), so this reveals
 * nothing to them beyond what the vault screens already show — and it reveals
 * only tag names and counts, never an entry's contents.
 */

const AUDIT_LIMIT = 50;
const MAX_BODY_BYTES = 32 * 1024;
/** A card name longer than the vault's own name cap is not a name. */
const CARD_NAME_MAX = 100;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const visibleCardName = (value: unknown): string | undefined => {
    if (typeof value !== "string") return undefined;
    const text = value.trim();
    if (!text || text.length > CARD_NAME_MAX || EMAIL.test(text))
        return undefined;
    return text;
};

/**
 * The name drawn on a credential card.
 *
 * Order is the custom name, then the note, then (for this deployment's own
 * vault) the plaintext display name. An Ente binding stores the account email
 * in `displayName`, so that field is not a candidate. A value that is empty,
 * too long, or an email is skipped. When nothing remains the card uses
 * `Vault` or `Ente Auth`, which the screen translates.
 */
export function adminSourceName(
    source: {
        sourceId: string;
        type: "kv" | "ente";
        registryName: string;
        providerNote?: string;
    },
    labels: ReadonlyMap<string, SourceLabel>,
): string {
    const own = labels.get(source.sourceId);
    const vault =
        source.type === "kv" || source.sourceId === LOCAL_SOURCE_ID;
    const legacy = vault ? undefined : labels.get("ente");
    const candidates = vault
        ? [own?.name, own?.note, source.registryName, source.providerNote]
        : [own?.name, own?.note, legacy?.name, legacy?.note, source.providerNote];
    for (const candidate of candidates) {
        const text = visibleCardName(candidate);
        if (text) return text;
    }
    return vault ? "Vault" : "Ente Auth";
}

export interface McpSourceSummary {
    sourceId: string;
    /**
     * The name the credential card shows: a custom label, or the stable default
     * `Vault` / `Ente Auth`. Never the bound account email, and never the
     * source id. The screen localizes the two defaults.
     */
    name: string;
    type: "kv" | "ente";
    mode: "display" | "mirror";
    entryCount: number;
    /** False for a `display` source: its entries are not in this KV at all. */
    readable: boolean;
    tags: string[];
}

export interface McpAdminData {
    enabled: boolean;
    credentials: ReturnType<typeof credentialView>[];
    sources: McpSourceSummary[];
    audit: Awaited<ReturnType<typeof readAudit>>;
    limits: {
        maxNameLength: number;
        maxExpiryDays: number;
        auditRetentionDays: number;
    };
}

class McpAdminError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

const invalid = (message = "Invalid MCP request fields") =>
    new McpAdminError(400, "INVALID_REQUEST", message);
const notFound = () =>
    new McpAdminError(404, "MCP_CREDENTIAL_NOT_FOUND", "MCP credential not found");
const unavailable = () =>
    new McpAdminError(503, "MCP_UNAVAILABLE", "MCP storage is temporarily unavailable");

const respond = (data: unknown, status = 200) =>
    Response.json(success(data), {
        status,
        headers: { "Cache-Control": "no-store" },
    });

const fail = (issue: McpAdminError) =>
    Response.json(failure(issue.code, issue.message), {
        status: issue.status,
        headers: { "Cache-Control": "no-store" },
    });

/**
 * Records an administrative action. These are audit events like any read: the
 * log has to answer "who turned MCP on, and who could read what" as well as
 * "who read what". A failed write here does not fail the action — the action is
 * already done and reporting it as failed would be a lie — but it is the one
 * place where a missing record is tolerated, and only for management.
 */
const record = async (
    kv: VaultKV,
    tool: string,
    event: { reason?: string; entryId?: string } = {},
) => {
    await appendAudit(kv, {
        at: Date.now(),
        credentialId: "admin",
        credentialName: "administrator",
        tool,
        result: "ok",
        ...event,
    }).catch(() => undefined);
};

/** A JSON body, or `undefined` when it is not a small JSON object. */
async function readBody(request: Request): Promise<Record<string, unknown> | undefined> {
    const contentType = request.headers
        .get("Content-Type")
        ?.split(";")[0]
        ?.trim()
        .toLowerCase();
    if (contentType !== "application/json") throw invalid("Expected application/json");
    const reader = request.body?.getReader();
    if (!reader) return undefined;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
            void reader.cancel().catch(() => undefined);
            throw new McpAdminError(413, "BODY_TOO_LARGE", "MCP request is too large");
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    try {
        const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
        if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
        return value as Record<string, unknown>;
    } catch {
        return undefined;
    }
}

/**
 * Every source this deployment knows, as the grant editor needs it.
 *
 * The tag list is the union of the tags on the partition's entries, read by
 * opening the partition with the vault key. A `display` source has no entries
 * here by construction, so it is reported with no tags and marked unreadable —
 * MCP cannot serve it and the screen says so instead of offering a grant that
 * would match nothing.
 */
async function sourceSummaries(
    kv: VaultKV,
    secrets: VaultKeySecrets,
): Promise<{ sources: McpSourceSummary[]; known: Set<string> }> {
    const vault = await readVaultSources(kv).catch(() => null);
    if (!vault) return { sources: [], known: new Set() };
    const stored = await readVaultKey(
        kv,
        secrets.current,
        secrets.previous,
    ).catch(() => "unreadable" as const);
    const vaultId =
        stored && stored !== "unreadable" ? stored.record.vaultId : undefined;
    const key =
        stored && stored !== "unreadable" && isWrappedVaultKey(stored.record)
            ? stored.key
            : undefined;
    try {
        const naming = await readSourceNaming(kv, vaultId, key).catch(() => ({
            labels: new Map<string, SourceLabel>(),
            notes: new Map<string, string>(),
        }));
        const summaries: McpSourceSummary[] = [];
        for (const source of vault.sources) {
            const readable = source.mode !== "display";
            const tags = new Set<string>();
            // A display source keeps nothing here, so there is nothing to open;
            // an unreadable key means the tags are simply unknown, which the
            // screen shows as an empty list rather than as an error.
            if (readable && key && vaultId)
                {
                    const listed = await listEntries(
                        { kv, key, vaultId },
                        { sourceId: source.sourceId, mode: "all" },
                    );
                    if (listed.status === "ok")
                        for (const entry of listed.entries)
                            for (const tag of entry.tags) tags.add(tag);
                }
            summaries.push({
                sourceId: source.sourceId,
                name: adminSourceName(
                    {
                        sourceId: source.sourceId,
                        type: source.type,
                        registryName: source.name,
                        providerNote: naming.notes.get(source.sourceId),
                    },
                    naming.labels,
                ),
                type: source.type,
                mode: source.mode,
                entryCount: source.entryCount ?? 0,
                readable,
                tags: [...tags].sort(),
            });
        }
        return { sources: summaries, known: new Set(summaries.map((row) => row.sourceId)) };
    } finally {
        key?.fill(0);
    }
}

/** The body of a create or update: name, grants, expiry. */
function readCredentialFields(
    body: Record<string, unknown>,
    known: ReadonlySet<string>,
    partial: boolean,
) {
    const allowed = ["name", "grants", "expiresInDays"];
    for (const key of Object.keys(body))
        if (!allowed.includes(key)) throw invalid(`Unknown field: ${key}`);
    const fields: {
        name?: string;
        grants?: McpGrant[];
        expiresInDays?: number;
    } = {};
    if (body.name !== undefined || !partial) {
        const name = body.name;
        if (typeof name !== "string" || !name.trim().length || name.length > NAME_MAX_LENGTH)
            throw invalid("A credential needs a name of at most 80 characters");
        fields.name = name.trim();
    }
    if (body.grants !== undefined || !partial) {
        const grants = parseGrants(body.grants, known);
        if (!grants) throw invalid("Invalid grants");
        fields.grants = grants;
    }
    if (body.expiresInDays !== undefined) {
        const days = body.expiresInDays;
        if (
            typeof days !== "number" ||
            !Number.isSafeInteger(days) ||
            days < 1 ||
            days > EXPIRY_DAYS_MAX
        )
            throw invalid(`expiresInDays must be 1 to ${EXPIRY_DAYS_MAX}`);
        fields.expiresInDays = days;
    }
    return fields;
}

export function createMcpAdminHandler() {
    return async function handleMcpAdmin(
        request: Request,
        path: string,
        kv: VaultKV | undefined,
        secrets: VaultKeySecrets,
    ): Promise<Response> {
        try {
            if (!kv) throw unavailable();
            const store = () => kv;
            const credentialPath = /^\/mcp\/credentials\/([^/]+)$/.exec(path);

            if (path === "/mcp" && request.method === "GET") {
                const [config, credentials, inventory, audit] = await Promise.all([
                    readConfig(store()),
                    readCredentials(store()),
                    sourceSummaries(store(), secrets),
                    readAudit(store(), AUDIT_LIMIT),
                ]);
                const used = await readLastUsed(
                    store(),
                    credentials.map((credential) => credential.id),
                );
                const data: McpAdminData = {
                    enabled: config.enabled,
                    credentials: credentials.map((credential) =>
                        viewCredential(credential, used.get(credential.id)),
                    ),
                    sources: inventory.sources,
                    audit,
                    limits: {
                        maxNameLength: NAME_MAX_LENGTH,
                        maxExpiryDays: EXPIRY_DAYS_MAX,
                        auditRetentionDays: 90,
                    },
                };
                return respond(data);
            }

            if (path === "/mcp" && request.method === "PUT") {
                const body = await readBody(request);
                if (!body || typeof body.enabled !== "boolean")
                    throw invalid("Expected an enabled flag");
                for (const key of Object.keys(body))
                    if (key !== "enabled") throw invalid(`Unknown field: ${key}`);
                await writeConfig(store(), body.enabled);
                await record(store(), body.enabled ? "mcp.enable" : "mcp.disable");
                return respond({ enabled: body.enabled });
            }

            if (path === "/mcp/credentials" && request.method === "POST") {
                const body = await readBody(request);
                if (!body) throw invalid();
                const { known } = await sourceSummaries(store(), secrets);
                const fields = readCredentialFields(body, known, false);
                const created = await createCredential(store(), {
                    name: fields.name!,
                    grants: fields.grants!,
                    ...(fields.expiresInDays !== undefined && {
                        expiresInDays: fields.expiresInDays,
                    }),
                });
                if (created.ok)
                    await record(store(), "mcp.credential.create", {
                        reason: created.credential.id,
                    });
                if (!created.ok)
                    throw created.reason === "limit"
                        ? new McpAdminError(
                              409,
                              "MCP_CREDENTIAL_LIMIT",
                              "The credential limit has been reached",
                          )
                        : invalid();
                return respond(
                    { credential: credentialView(created.credential), token: created.token },
                    201,
                );
            }

            if (credentialPath) {
                const id = credentialPath[1]!;
                const credentials = await readCredentials(store());
                const existing = credentials.find((credential) => credential.id === id);
                if (!existing) throw notFound();

                if (request.method === "PUT") {
                    const body = await readBody(request);
                    if (!body) throw invalid();
                    const { known } = await sourceSummaries(store(), secrets);
                    const fields = readCredentialFields(body, known, true);
                    const updated: McpCredential = {
                        ...existing,
                        ...(fields.name !== undefined && { name: fields.name }),
                        ...(fields.grants !== undefined && { grants: fields.grants }),
                    };
                    if (fields.expiresInDays !== undefined)
                        updated.expiresAt =
                            Date.now() + fields.expiresInDays * 24 * 60 * 60 * 1000;
                    const next = credentials.map((credential) =>
                        credential.id === id ? updated : credential,
                    );
                    await writeCredentials(store(), next);
                    await record(store(), "mcp.credential.update", { reason: id });
                    const used = await readLastUsed(store(), [id]);
                    return respond({
                        credential: viewCredential(updated, used.get(id)),
                    });
                }

                if (request.method === "DELETE") {
                    // Delete, not tombstone: the audit log carries its own copy
                    // of the credential's name, so the history stays readable
                    // after the record is gone, and a deleted credential cannot
                    // be un-revoked by mistake.
                    await writeCredentials(
                        store(),
                        credentials.filter((credential) => credential.id !== id),
                    );
                    await forgetLastUsed(store(), id);
                    await record(store(), "mcp.credential.delete", { reason: id });
                    return respond({ removed: id });
                }
            }

            throw new McpAdminError(404, "NOT_FOUND", "Unknown MCP API route");
        } catch (error) {
            if (error instanceof McpAdminError) return fail(error);
            if (error instanceof McpStoreError)
                return fail(new McpAdminError(503, error.code, error.message));
            return fail(unavailable());
        }
    };
}

/** Re-exported so the settings screen's types can be checked against the API. */
export type { McpCredential, McpGrant, normalizeTags };
