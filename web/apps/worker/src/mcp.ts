import { LOCAL_SOURCE_ID } from "../../auth/src/services/auth-workers/vault/types";
import {
    appendAudit,
    authorizeBearer,
    grantFor,
    grantedSources,
    markCredentialUsed,
    MCP_MAX_BODY_BYTES,
    MCP_PROTOCOL_VERSION,
    MCP_PROTOCOL_VERSIONS,
    McpStoreError,
    readConfig,
    readCredentials,
    type McpAuditEvent,
    type McpCredential,
    type McpGrant,
} from "./mcp-store";
import {
    listEntries,
    openEntry,
    readVaultSources,
    type McpSource,
    type OpenedEntry,
} from "./mcp-vault";
import { generateCode, isSupportedOtp } from "./otp";
import { failure } from "./response";
import { readVaultKey } from "./vault-key";
import type { VaultKV, VaultKeySecrets } from "./vault";

/**
 * `POST /mcp` — the read-only MCP surface.
 *
 * Shape: Streamable HTTP JSON-RPC 2.0, POST only (GET and DELETE answer 405),
 * protocol revision 2025-06-18 with the two earlier revisions negotiated down,
 * Bearer credentials, no sessions and no server-initiated messages.
 *
 * What this endpoint will and will not do is the point of the feature, so it is
 * stated once here rather than per tool:
 *
 * - it **never returns a secret**. No tool reads an entry's `secret`, and an
 *   entry's response is built field by field, so a field added to `VaultOtp`
 *   later cannot leak by being spread.
 * - it **never writes the vault**. Every tool is a read; HOTP's counter is
 *   echoed, never advanced and never stored. A tool call records an audit event
 *   and a separate last-used timestamp. `initialize`, `ping` and `tools/list`
 *   do neither: they are handshakes, and logging them floods the access log.
 * - it **decrypts only inside a granted partition** (`mcp-vault.ts`), with the
 *   master key the Worker can already open for a signed-in tab, so the new trust
 *   is the credential itself, not the decryption.
 * - it **fails closed**. MCP disabled is 403; an unparseable stored record is
 *   503; an audit write that fails refuses the tool call, before any code is
 *   returned.
 *
 * Rate limiting: one in-memory token bucket per credential (60 calls a minute,
 * refilled continuously) plus a per-address bucket for requests carrying a bad
 * or missing token. Both are isolate state, so they bound one isolate's work;
 * the account-wide limit belongs to the deployed zone's own rules. Nothing in
 * this file makes an outbound request.
 */

const RATE_PER_MINUTE = 60;
const BAD_TOKEN_PER_MINUTE = 30;
const BUCKET_IDLE_MS = 10 * 60 * 1000;
const MAX_BUCKETS = 2048;
const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 100;

interface Bucket {
    tokens: number;
    updatedAt: number;
}

/**
 * A refilling bucket per key, with no timer thread (Workers have none): a bucket
 * regains capacity from elapsed time the next time it is used.
 */
export class TokenBucket {
    private readonly buckets = new Map<string, Bucket>();

    constructor(
        private readonly capacity: number,
        private readonly windowMs = 60_000,
        private readonly now: () => number = Date.now,
    ) {}

    /** True when the call may proceed; consumes one token when it does. */
    take(key: string): boolean {
        const now = this.now();
        for (const [name, bucket] of this.buckets) {
            // Insertion order is use order, so the first live entry ends the
            // sweep.
            if (now - bucket.updatedAt < BUCKET_IDLE_MS) break;
            this.buckets.delete(name);
        }
        let bucket = this.buckets.get(key);
        if (!bucket) {
            if (this.buckets.size >= MAX_BUCKETS) {
                const oldest = this.buckets.keys().next().value;
                if (oldest !== undefined) this.buckets.delete(oldest);
            }
            bucket = { tokens: this.capacity, updatedAt: now };
        } else {
            const refill = ((now - bucket.updatedAt) / this.windowMs) * this.capacity;
            bucket.tokens = Math.min(this.capacity, bucket.tokens + refill);
            bucket.updatedAt = now;
            this.buckets.delete(key);
        }
        this.buckets.set(key, bucket);
        if (bucket.tokens < 1) return false;
        bucket.tokens -= 1;
        return true;
    }

    /** Test hook: a fresh isolate starts empty, which is this. */
    reset() {
        this.buckets.clear();
    }
}

export interface McpDeps {
    kv: VaultKV;
    secrets: VaultKeySecrets;
    now: number;
}

const TOOL_DEFINITIONS = [
    {
        name: "list_sources",
        title: "List sources",
        description:
            "Lists the data sources this credential may read, with the grant that applies to each.",
        inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    {
        name: "list_tags",
        title: "List tags",
        description:
            "Lists the tags used inside the readable sources, with how many readable entries carry each.",
        inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    {
        name: "list_entries",
        title: "List entries",
        description:
            "Lists readable entries as issuer, account, type and tags. No secret and no code is ever returned here.",
        inputSchema: {
            type: "object",
            properties: {
                sourceId: { type: "string", description: "Restrict to one source" },
                tag: { type: "string", description: "Restrict to one tag" },
                query: {
                    type: "string",
                    description: "Case-insensitive match on issuer or account",
                },
                limit: {
                    type: "integer",
                    minimum: 1,
                    maximum: MAX_LIST_LIMIT,
                    description: `Maximum entries to return, 1 to ${MAX_LIST_LIMIT}`,
                },
            },
            additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    {
        name: "get_code",
        title: "Get verification code",
        description:
            "Returns the current verification code for one readable entry. totp and steam also return the next code and the seconds it becomes current; hotp returns the code for its stored counter and the counter + 1 value as a preview and never advances it. Secrets are never returned.",
        inputSchema: {
            type: "object",
            properties: {
                entryId: { type: "string", description: "Entry id from list_entries" },
                sourceId: {
                    type: "string",
                    description: "Optional source hint; the id alone is enough",
                },
            },
            required: ["entryId"],
            additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
] as const;

export type McpToolName = (typeof TOOL_DEFINITIONS)[number]["name"];

const JSON_RPC_INVALID_REQUEST = -32600;
const JSON_RPC_METHOD_NOT_FOUND = -32601;
const JSON_RPC_INVALID_PARAMS = -32602;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    Response.json(body, {
        status,
        headers: {
            "Content-Type": "application/json",
            // The streamable transport asks clients to accept both encodings;
            // this server only ever answers with one JSON body.
            "Mcp-Protocol-Version": MCP_PROTOCOL_VERSION,
            ...headers,
        },
    });

const rpcError = (id: unknown, code: number, message: string) =>
    json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** A tool result: the structured value plus the same JSON as its one text part. */
const toolResult = (value: unknown) => ({
    content: [{ type: "text", text: JSON.stringify(value) }],
    structuredContent: value,
    isError: false,
});

const toolError = (message: string, reason: string) => ({
    content: [{ type: "text", text: message }],
    structuredContent: { error: reason },
    isError: true,
});

const AUDIT_FAILED = "The audit log could not be written, so this call was refused";

/** The request body, or `"too-large"` once it passes the ceiling. */
async function readJsonBody(request: Request): Promise<unknown | "too-large"> {
    const declared = Number(request.headers.get("Content-Length") ?? "");
    if (Number.isFinite(declared) && declared > MCP_MAX_BODY_BYTES)
        return "too-large";
    const reader = request.body?.getReader();
    if (!reader) return undefined;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MCP_MAX_BODY_BYTES) {
            void reader.cancel().catch(() => undefined);
            return "too-large";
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
        return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
        return undefined;
    }
}

/**
 * DNS-rebinding guard: a browser always sends `Origin` on a cross-origin
 * request, so an `Origin` that is not this Host is refused. A non-browser client
 * sends none and is judged by its credential, like the Folder MCP.
 */
const originAllowed = (request: Request) => {
    const origin = request.headers.get("Origin");
    if (origin === null) return true;
    return origin === new URL(request.url).origin;
};

/** The address a failed authentication is charged to, when there is one. */
const addressOf = (request: Request) =>
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For") ??
    "unattributed";

interface ListFilters {
    sourceId?: string;
    tag?: string;
    query?: string;
    limit: number;
}

const readListFilters = (args: Record<string, unknown>): ListFilters | undefined => {
    const filters: ListFilters = { limit: DEFAULT_LIST_LIMIT };
    for (const key of Object.keys(args))
        if (!["sourceId", "tag", "query", "limit"].includes(key)) return undefined;
    for (const key of ["sourceId", "tag", "query"] as const) {
        const value = args[key];
        if (value === undefined) continue;
        if (typeof value !== "string" || value.length > 200) return undefined;
        if (value.length) filters[key] = value;
    }
    const limit = args.limit;
    if (limit !== undefined) {
        if (
            typeof limit !== "number" ||
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > MAX_LIST_LIMIT
        )
            return undefined;
        filters.limit = limit;
    }
    return filters;
};

/**
 * The service, built once per Worker and reused by every request: the rate
 * buckets only mean something if they survive between requests.
 */
export function createMcpHandler() {
    const credentialBuckets = new TokenBucket(RATE_PER_MINUTE);
    const addressBuckets = new TokenBucket(BAD_TOKEN_PER_MINUTE);

    /** Files an event; `false` means the log refused the write. */
    const audit = async (
        kv: VaultKV,
        event: Omit<McpAuditEvent, "credentialId" | "credentialName"> & {
            credentialId?: string;
            credentialName?: string;
        },
    ) => {
        try {
            await appendAudit(kv, {
                credentialId: "anonymous",
                credentialName: "",
                ...event,
            });
            return true;
        } catch {
            return false;
        }
    };

    /** Opens the master key for this request; the caller zeroes `key`. */
    const openVault = async (deps: McpDeps) => {
        const stored = await readVaultKey(
            deps.kv,
            deps.secrets.current,
            deps.secrets.previous,
        ).catch(() => "unreadable" as const);
        if (!stored || stored === "unreadable") return "unavailable" as const;
        return { kv: deps.kv, key: stored.key, vaultId: stored.record.vaultId };
    };

    return async function handleMcp(
        request: Request,
        deps: McpDeps,
    ): Promise<Response> {
        const now = deps.now;
        const { kv } = deps;

        if (request.method !== "POST")
            return json(failure("METHOD_NOT_ALLOWED", "MCP accepts POST only"), 405, {
                Allow: "POST",
            });
        if (!originAllowed(request))
            return json(failure("FORBIDDEN", "Origin mismatch"), 403);

        // The switch decides before anything else, including authentication.
        let config: { enabled: boolean };
        let credentials: McpCredential[];
        try {
            config = await readConfig(kv);
            if (!config.enabled) {
                await audit(kv, {
                    at: now,
                    tool: "request",
                    result: "denied",
                    reason: "disabled",
                });
                return json(failure("MCP_DISABLED", "MCP access is turned off"), 403);
            }
            credentials = await readCredentials(kv);
        } catch (error) {
            const issue =
                error instanceof McpStoreError
                    ? error
                    : new McpStoreError("MCP_UNAVAILABLE", "MCP storage failed");
            return json(failure(issue.code, issue.message), 503);
        }

        const bearer = await authorizeBearer(
            credentials,
            request.headers.get("Authorization"),
            now,
        );
        if (!bearer) {
            if (!addressBuckets.take(addressOf(request)))
                return json(
                    failure("RATE_LIMITED", "Too many unauthorized attempts"),
                    429,
                    { "Retry-After": "60", "WWW-Authenticate": "Bearer" },
                );
            await audit(kv, {
                at: now,
                tool: "request",
                result: "denied",
                reason: "credential",
            });
            return json(failure("UNAUTHORIZED", "A valid MCP credential is required"), 401, {
                "WWW-Authenticate": 'Bearer realm="onme-mcp"',
            });
        }
        const credential = bearer.credential;
        const identity = {
            credentialId: credential.id,
            credentialName: credential.name,
        };
        if (!credentialBuckets.take(credential.id)) {
            await audit(kv, {
                ...identity,
                at: now,
                tool: "request",
                result: "denied",
                reason: "rate_limited",
            });
            return json(failure("RATE_LIMITED", "Too many MCP calls"), 429, {
                "Retry-After": "60",
            });
        }

        const body = await readJsonBody(request);
        if (body === "too-large")
            return json(failure("PAYLOAD_TOO_LARGE", "MCP request is too large"), 413);
        if (Array.isArray(body))
            return rpcError(null, JSON_RPC_INVALID_REQUEST, "JSON-RPC batches are not supported");
        const call = body as
            | { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown }
            | null
            | undefined;
        if (
            typeof call !== "object" ||
            call === null ||
            call.jsonrpc !== "2.0" ||
            typeof call.method !== "string"
        )
            return rpcError(
                typeof call === "object" && call !== null ? call.id : null,
                JSON_RPC_INVALID_REQUEST,
                "Expected a JSON-RPC 2.0 request object",
            );

        const id = call.id ?? null;
        // A notification has no id: acknowledged with 202 and no body. The
        // protocol's only notification here is `notifications/initialized`, but
        // any notification is answered the same way rather than with an error,
        // which is what the spec asks a server to do. Handshakes are not audited.
        if (!("id" in call) || call.id === undefined)
            return new Response(null, {
                status: 202,
                headers: { "Mcp-Protocol-Version": MCP_PROTOCOL_VERSION },
            });

        if (call.method === "initialize") {
            const requested = (call.params as { protocolVersion?: unknown } | undefined)
                ?.protocolVersion;
            const version =
                typeof requested === "string" &&
                (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
                    ? requested
                    : MCP_PROTOCOL_VERSION;
            return json({
                jsonrpc: "2.0",
                id,
                result: {
                    protocolVersion: version,
                    capabilities: { tools: { listChanged: false } },
                    serverInfo: { name: "onme", version: "0.1.0" },
                },
            });
        }

        if (call.method === "ping")
            return json({ jsonrpc: "2.0", id, result: {} });

        if (call.method === "tools/list")
            return json({ jsonrpc: "2.0", id, result: { tools: TOOL_DEFINITIONS } });

        if (call.method !== "tools/call")
            return rpcError(id, JSON_RPC_METHOD_NOT_FOUND, "Unknown method");

        // Any tool call, including a refusal, counts as use. The write does not
        // touch the credential record.
        await markCredentialUsed(kv, credential.id, now);

        const params = call.params as { name?: unknown; arguments?: unknown } | undefined;
        const name = params?.name;
        const tool = TOOL_DEFINITIONS.find((entry) => entry.name === name);
        if (typeof name !== "string" || !tool) {
            await audit(kv, {
                ...identity,
                at: now,
                tool: "tools/call",
                result: "denied",
                reason: "unknown_tool",
            });
            return rpcError(id, JSON_RPC_INVALID_PARAMS, "Unknown tool");
        }
        const args = params?.arguments === undefined ? {} : params.arguments;
        if (typeof args !== "object" || args === null || Array.isArray(args)) {
            await audit(kv, {
                ...identity,
                at: now,
                tool: name,
                result: "denied",
                reason: "invalid_params",
            });
            return rpcError(id, JSON_RPC_INVALID_PARAMS, "Arguments must be an object");
        }
        const callArgs = args as Record<string, unknown>;

        const refuse = async (reason: string, message: string) => {
            const written = await audit(kv, {
                ...identity,
                at: now,
                tool: name,
                result: "denied",
                reason,
            });
            return json({
                jsonrpc: "2.0",
                id,
                result: toolError(written ? message : AUDIT_FAILED, written ? reason : "audit_unavailable"),
            });
        };

        /** A success that still has to be logged before it is answered. */
        const succeed = async (value: unknown, event: Partial<McpAuditEvent> = {}) => {
            const written = await audit(kv, {
                ...identity,
                at: now,
                tool: name,
                result: "ok",
                ...event,
            });
            if (!written)
                return json({
                    jsonrpc: "2.0",
                    id,
                    result: toolError(AUDIT_FAILED, "audit_unavailable"),
                });
            return json({ jsonrpc: "2.0", id, result: toolResult(value) });
        };

        if (name === "list_sources") {
            if (Object.keys(callArgs).length)
                return refuse("invalid_params", "list_sources takes no arguments");
            const sources = await collectSources(kv, credential.grants);
            return succeed(
                sources.map((source) => {
                    const grant = grantFor(credential.grants, source.sourceId)!;
                    return {
                        sourceId: source.sourceId,
                        name: source.name,
                        type: source.type,
                        mode: source.mode,
                        grant: {
                            mode: grant.mode,
                            ...(grant.tags && { tags: grant.tags }),
                            ...(grant.includeUntagged && { includeUntagged: true }),
                        },
                    };
                }),
            );
        }

        if (name === "list_tags") {
            if (Object.keys(callArgs).length)
                return refuse("invalid_params", "list_tags takes no arguments");
            const access = await openVault(deps);
            if (access === "unavailable")
                return refuse("vault_unavailable", "The vault is not readable");
            const counts = new Map<string, number>();
            try {
                for (const grant of credential.grants) {
                    const listed = await listEntries(access, grant);
                    if (listed.status !== "ok") continue;
                    for (const entry of listed.entries)
                        for (const tag of entry.tags) {
                            const key = `${entry.sourceId}\u0000${tag}`;
                            counts.set(key, (counts.get(key) ?? 0) + 1);
                        }
                }
            } finally {
                access.key.fill(0);
            }
            const tags = [...counts.entries()]
                .map(([key, count]) => {
                    const [sourceId = "", tag = ""] = key.split("\u0000");
                    return { sourceId, tag, count };
                })
                .sort(
                    (a, b) =>
                        a.sourceId.localeCompare(b.sourceId) ||
                        b.count - a.count ||
                        a.tag.localeCompare(b.tag),
                );
            return succeed(tags);
        }

        if (name === "list_entries") {
            const filters = readListFilters(callArgs);
            if (!filters) return refuse("invalid_params", "Invalid list_entries arguments");
            if (filters.sourceId && !grantFor(credential.grants, filters.sourceId))
                return refuse("not_found", "Source not found");
            const access = await openVault(deps);
            if (access === "unavailable")
                return refuse("vault_unavailable", "The vault is not readable");
            const grants = filters.sourceId
                ? [grantFor(credential.grants, filters.sourceId)!]
                : credential.grants;
            const collected: OpenedEntry[] = [];
            try {
                for (const grant of grants) {
                    const listed = await listEntries(access, grant);
                    if (listed.status !== "ok") continue;
                    for (const entry of listed.entries) {
                        if (filters.tag && !entry.tags.includes(filters.tag)) continue;
                        if (filters.query) {
                            const needle = filters.query.toLowerCase();
                            if (
                                !entry.issuer.toLowerCase().includes(needle) &&
                                !entry.account.toLowerCase().includes(needle)
                            )
                                continue;
                        }
                        collected.push(entry);
                    }
                }
            } finally {
                access.key.fill(0);
            }
            const page = collected.slice(0, filters.limit);
            return succeed(
                {
                    entries: page.map((entry) => ({
                        id: entry.id,
                        sourceId: entry.sourceId,
                        issuer: entry.issuer,
                        account: entry.account,
                        type: entry.type,
                        tags: entry.tags,
                        digits: entry.digits,
                        period: entry.period,
                    })),
                    total: collected.length,
                    ...(collected.length > page.length && { truncated: true }),
                },
                { reason: `entries:${page.length}` },
            );
        }

        // get_code
        const entryId = callArgs.entryId;
        if (typeof entryId !== "string" || !entryId.length || entryId.length > 200)
            return refuse("invalid_params", "entryId is required");
        if (callArgs.sourceId !== undefined && typeof callArgs.sourceId !== "string")
            return refuse("invalid_params", "sourceId must be a string");
        for (const key of Object.keys(callArgs))
            if (!["entryId", "sourceId"].includes(key))
                return refuse("invalid_params", "Unknown get_code argument");
        const hint = callArgs.sourceId as string | undefined;
        // A hint without a grant is not even looked at; without one, the
        // credential's own grant order decides which partitions are tried.
        const candidates: McpGrant[] = hint
            ? [grantFor(credential.grants, hint)].filter(
                  (grant): grant is McpGrant => grant !== undefined,
              )
            : credential.grants;
        if (!candidates.length) return refuse("not_found", "Entry not found");
        const access = await openVault(deps);
        if (access === "unavailable")
            return refuse("vault_unavailable", "The vault is not readable");
        let found: OpenedEntry | undefined;
        try {
            for (const grant of candidates) {
                const opened = await openEntry(access, grant, entryId);
                if (opened.status === "ok") {
                    found = opened.entry;
                    break;
                }
            }
        } finally {
            access.key.fill(0);
        }
        // Unknown id, another partition, the trash, outside the grant: one
        // answer, so a caller cannot probe what it may not read.
        if (!found) return refuse("not_found", "Entry not found");
        if (!isSupportedOtp(found.otp))
            return refuse("unsupported_entry", "This entry cannot be read by MCP");
        let code;
        try {
            code = await generateCode(found.otp, now);
        } catch {
            return refuse("unsupported_entry", "This entry cannot be read by MCP");
        }
        return succeed(
            {
                id: found.id,
                sourceId: found.sourceId,
                issuer: found.issuer,
                account: found.account,
                type: found.type,
                code: code.code,
                ...(code.nextCode !== undefined && { nextCode: code.nextCode }),
                ...(code.secondsRemaining !== undefined && {
                    secondsRemaining: code.secondsRemaining,
                }),
                ...(code.counter !== undefined && { counter: code.counter }),
            },
            {
                entryId: found.id,
                issuer: found.issuer,
                account: found.account,
                sourceId: found.sourceId,
            },
        );
    };
}

/**
 * The granted sources, names included. A grant that names a source the vault no
 * longer has is still listed — dropping it would make the settings screen and
 * `list_sources` disagree — with the source id doubled as its name.
 */
async function collectSources(kv: VaultKV, grants: McpGrant[]): Promise<McpSource[]> {
    const vault = await readVaultSources(kv).catch(() => null);
    const known = new Map((vault?.sources ?? []).map((source) => [source.sourceId, source]));
    return grantedSources(grants).map((sourceId) => {
        const source = known.get(sourceId);
        return {
            sourceId,
            name: source?.name || sourceId,
            type: source?.type ?? (sourceId === LOCAL_SOURCE_ID ? "kv" : "ente"),
            mode: source?.mode ?? "mirror",
            entryCount: source?.entryCount ?? null,
        };
    });
}
