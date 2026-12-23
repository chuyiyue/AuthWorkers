import { isSourceId, LOCAL_SOURCE_ID, type VaultOtp } from "../../auth/src/services/auth-workers/vault/types";
import { base64 } from "./password";
import type { VaultKV } from "./vault";

/**
 * What an MCP client may read, and everything that decides it.
 *
 * The design is Roye's (2026-12-22 23:52): an MCP client may be given a data
 * source, or a source's tags, and it may only ever ask this deployment for the
 * code it produces — never for a secret. This module holds the three pieces
 * that decision rests on:
 *
 * 1. **The stored shape.** Beside the vault, never inside it: `mcp:config`
 *    (`{ enabled }`), `mcp:credentials` (an array of records),
 *    `mcp:last-used:{id}` (one timestamp per credential) and `mcp:audit:*`
 *    (one key per event, expiring after 90 days). The vault's own keys and
 *    formats are untouched. A use writes only its timestamp key, so it cannot
 *    race a grant edit and put the old grants back.
 * 2. **The grant.** `{ sourceId, mode: "all" | "tags", tags?, includeUntagged? }`.
 *    A source without a grant is not readable at all — not listed, not
 *    searchable, not decodable — and the *partition* an entry was read from is
 *    the authority, never a `sourceId` field inside the entry's plaintext.
 * 3. **The token.** `onme_mcp_` + 32 random bytes, base64url. Only its
 *    SHA-256 hash is stored, and it is compared in constant time, so a KV dump
 *    yields no usable credential. The plaintext token exists once, in the
 *    creation response, and is never written anywhere by this Worker.
 *
 * Everything here fails closed: a config or credential record that does not
 * parse is treated as "MCP is broken", which refuses MCP traffic and reports
 * 503 to the admin API, rather than being silently reset to a working default.
 */

export const MCP_PATH = "/mcp";
export const MCP_CONFIG_KEY = "mcp:config";
export const MCP_CREDENTIALS_KEY = "mcp:credentials";
export const MCP_AUDIT_PREFIX = "mcp:audit:";
/** Per-credential use time. Kept off the credential record so a use cannot rewrite grants. */
export const MCP_LAST_USED_PREFIX = "mcp:last-used:";

/** Protocol revisions this server speaks, newest first. */
export const MCP_PROTOCOL_VERSIONS = [
    "2025-06-18",
    "2025-03-26",
    "2024-11-05",
] as const;
export const MCP_PROTOCOL_VERSION = MCP_PROTOCOL_VERSIONS[0];

/** Request body ceiling: these are small JSON-RPC calls, not uploads. */
export const MCP_MAX_BODY_BYTES = 64 * 1024;

const TOKEN_PREFIX = "onme_mcp_";
/** 32 bytes of randomness, base64url, no padding. */
const TOKEN_PATTERN = /^onme_mcp_[A-Za-z0-9_-]{43}$/;
const TOKEN_BYTES = 32;

const MAX_CREDENTIALS = 32;
const MAX_GRANTS = 32;
const MAX_TAGS = 64;
const MAX_TAG_LENGTH = 64;
const MAX_NAME_LENGTH = 80;
const MAX_EXPIRY_DAYS = 3650;

export type McpGrantMode = "all" | "tags";

export interface McpGrant {
    sourceId: string;
    mode: McpGrantMode;
    /** Only for `mode: "tags"`; normalized (trimmed, deduped, bounded). */
    tags?: string[];
    /** `mode: "tags"` only: entries with no tags at all also match. */
    includeUntagged?: boolean;
}

/** What the admin API returns — the record minus the hash. */
export interface McpCredentialView {
    id: string;
    name: string;
    createdAt: number;
    lastUsedAt?: number;
    expiresAt?: number;
    revokedAt?: number;
    grants: McpGrant[];
}

export interface McpCredential extends McpCredentialView {
    /** SHA-256 of the token, base64. The token itself is never stored. */
    tokenHash: string;
}

export interface McpAuditEvent {
    at: number;
    credentialId: string;
    credentialName: string;
    tool: string;
    result: "ok" | "denied" | "error";
    /** Why a call was refused, as a category — never an argument's value. */
    reason?: string;
    /** Only on a successful read: what the client was shown, for the admin. */
    entryId?: string;
    issuer?: string;
    account?: string;
    sourceId?: string;
}

/* -------------------------------------------------------------------------- */
/* Reading and writing the stored records                                     */
/* -------------------------------------------------------------------------- */

type McpKV = VaultKV;

const asObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const isPositiveInteger = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/**
 * Trims, dedupes and bounds a tag list. Returns `undefined` when the value is
 * not a usable tag list at all, which the callers turn into a 400.
 */
export function normalizeTags(value: unknown): string[] | undefined {
    if (!Array.isArray(value) || value.length > MAX_TAGS) return undefined;
    const tags: string[] = [];
    for (const entry of value) {
        if (typeof entry !== "string") return undefined;
        const tag = entry.trim();
        if (!tag.length || tag.length > MAX_TAG_LENGTH) return undefined;
        if (!tags.includes(tag)) tags.push(tag);
    }
    return tags;
}

/**
 * Validates and normalizes the grants of a request body.
 *
 * `known` is the set of source ids this deployment has (the local vault plus
 * every configured mirror), so a typo is a 400 instead of a grant that silently
 * matches nothing.
 */
export function parseGrants(
    value: unknown,
    known: ReadonlySet<string>,
): McpGrant[] | undefined {
    if (!Array.isArray(value) || value.length > MAX_GRANTS) return undefined;
    const grants: McpGrant[] = [];
    for (const raw of value) {
        if (!asObject(raw)) return undefined;
        const { sourceId, mode, tags, includeUntagged } = raw;
        if (typeof sourceId !== "string" || !isSourceId(sourceId))
            return undefined;
        if (!known.has(sourceId)) return undefined;
        if (mode !== "all" && mode !== "tags") return undefined;
        if (grants.some((grant) => grant.sourceId === sourceId)) return undefined;
        if (mode === "all") {
            // Nothing else belongs on an all-source grant; accepting stray
            // fields would let a client believe a narrowing took effect.
            if (tags !== undefined || includeUntagged !== undefined)
                return undefined;
            grants.push({ sourceId, mode });
            continue;
        }
        const normalized = normalizeTags(tags);
        if (!normalized || !normalized.length) return undefined;
        if (includeUntagged !== undefined && typeof includeUntagged !== "boolean")
            return undefined;
        grants.push({
            sourceId,
            mode,
            tags: normalized,
            includeUntagged: includeUntagged === true,
        });
    }
    return grants;
}

const isGrant = (value: unknown): value is McpGrant =>
    asObject(value) &&
    typeof value.sourceId === "string" &&
    isSourceId(value.sourceId) &&
    (value.mode === "all" || value.mode === "tags") &&
    (value.mode === "all"
        ? value.tags === undefined && value.includeUntagged === undefined
        : Array.isArray(value.tags) &&
          value.tags.every((tag) => typeof tag === "string") &&
          (value.includeUntagged === undefined ||
              typeof value.includeUntagged === "boolean"));

const isCredential = (value: unknown): value is McpCredential =>
    asObject(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.tokenHash === "string" &&
    /^[A-Za-z0-9+/]{43}=$/.test(value.tokenHash) &&
    isPositiveInteger(value.createdAt) &&
    (value.lastUsedAt === undefined || isPositiveInteger(value.lastUsedAt)) &&
    (value.expiresAt === undefined || isPositiveInteger(value.expiresAt)) &&
    (value.revokedAt === undefined || isPositiveInteger(value.revokedAt)) &&
    Array.isArray(value.grants) &&
    value.grants.every(isGrant);

/** The public half of a record: exactly the fields the UI draws. */
export const credentialView = ({
    id,
    name,
    createdAt,
    lastUsedAt,
    expiresAt,
    revokedAt,
    grants,
}: McpCredential): McpCredentialView => ({
    id,
    name,
    createdAt,
    ...(lastUsedAt !== undefined && { lastUsedAt }),
    ...(expiresAt !== undefined && { expiresAt }),
    ...(revokedAt !== undefined && { revokedAt }),
    grants,
});

/** The view the settings screen draws, with the newer of the two use timestamps. */
export function viewCredential(
    credential: McpCredential,
    recorded?: number,
): McpCredentialView {
    const candidates = [credential.lastUsedAt, recorded].filter(isPositiveInteger);
    const lastUsedAt = candidates.length ? Math.max(...candidates) : undefined;
    return credentialView(
        lastUsedAt === undefined ? credential : { ...credential, lastUsedAt },
    );
}

export class McpStoreError extends Error {
    constructor(
        readonly code: "MCP_UNAVAILABLE" | "MCP_CONFIG_DAMAGED",
        message: string,
    ) {
        super(message);
    }
}

const unavailable = () =>
    new McpStoreError("MCP_UNAVAILABLE", "MCP storage is temporarily unavailable");
const damaged = () =>
    new McpStoreError(
        "MCP_CONFIG_DAMAGED",
        "Stored MCP settings are damaged and MCP is disabled until they are repaired",
    );

/** `{ enabled }`; a missing record reads as disabled. */
export async function readConfig(kv: McpKV): Promise<{ enabled: boolean }> {
    let raw: unknown;
    try {
        raw = await kv.get(MCP_CONFIG_KEY, "json");
    } catch {
        throw unavailable();
    }
    if (raw == null) return { enabled: false };
    if (!asObject(raw) || typeof raw.enabled !== "boolean") throw damaged();
    return { enabled: raw.enabled };
}

export async function writeConfig(kv: McpKV, enabled: boolean) {
    try {
        await kv.put(MCP_CONFIG_KEY, JSON.stringify({ enabled }));
    } catch {
        throw unavailable();
    }
}

export async function readCredentials(kv: McpKV): Promise<McpCredential[]> {
    let raw: unknown;
    try {
        raw = await kv.get(MCP_CREDENTIALS_KEY, "json");
    } catch {
        throw unavailable();
    }
    if (raw == null) return [];
    if (!Array.isArray(raw) || !raw.every(isCredential)) throw damaged();
    return raw;
}

export async function writeCredentials(
    kv: McpKV,
    credentials: McpCredential[],
) {
    try {
        await kv.put(MCP_CREDENTIALS_KEY, JSON.stringify(credentials));
    } catch {
        throw unavailable();
    }
}

/* -------------------------------------------------------------------------- */
/* Tokens                                                                     */
/* -------------------------------------------------------------------------- */

const urlBase64 = (bytes: Uint8Array) =>
    base64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/**
 * A fresh token and the hash to store. The token is returned to the caller once
 * and is not retained here; `withToken` in the MCP route is the only place it
 * ever appears outside this function's return value.
 */
export async function issueToken(): Promise<{ token: string; tokenHash: string }> {
    const random = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
    const token = TOKEN_PREFIX + urlBase64(random);
    return { token, tokenHash: await hashToken(token) };
}

export async function hashToken(token: string) {
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(token),
    );
    return base64(new Uint8Array(digest));
}

/** Constant-time comparison of two base64 hashes of equal length. */
function equalHash(a: string, b: string) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

export interface BearerResult {
    credential: McpCredential;
}

/**
 * Matches an `Authorization: Bearer …` value against the stored records.
 *
 * Every record is compared, in constant time, even after a match, so the work
 * done does not reveal which credential a token belongs to. An unknown, revoked
 * or expired token is the same answer — `undefined` — because the client can do
 * nothing useful with the difference and an attacker learns from it.
 */
export async function authorizeBearer(
    credentials: readonly McpCredential[],
    header: string | null,
    now = Date.now(),
): Promise<BearerResult | undefined> {
    if (!header) return undefined;
    const match = /^Bearer (.+)$/.exec(header.trim());
    if (!match) return undefined;
    const token = match[1]!.trim();
    if (!TOKEN_PATTERN.test(token)) return undefined;
    const hash = await hashToken(token);
    let found: McpCredential | undefined;
    for (const credential of credentials) {
        if (equalHash(credential.tokenHash, hash) && !found) found = credential;
    }
    if (!found) return undefined;
    if (found.revokedAt !== undefined) return undefined;
    if (found.expiresAt !== undefined && found.expiresAt <= now) return undefined;
    return { credential: found };
}

/** The record for an id, whether or not it is still usable. */
export const findCredential = (
    credentials: readonly McpCredential[],
    id: string,
) => credentials.find((credential) => credential.id === id);

/**
 * Rewrites one record. KV has no compare-and-swap, so two isolates writing at
 * the same instant can lose one update. Tool calls must not use this to store
 * `lastUsedAt`: a stale read would put the old grants back. That timestamp
 * lives on `mcp:last-used:{id}` instead.
 */
export async function updateCredential(
    kv: McpKV,
    id: string,
    patch: (credential: McpCredential) => McpCredential,
) {
    const credentials = await readCredentials(kv);
    const index = credentials.findIndex((credential) => credential.id === id);
    if (index < 0) return undefined;
    const next = patch(credentials[index]!);
    const updated = [...credentials];
    updated[index] = next;
    await writeCredentials(kv, updated);
    return next;
}

/* -------------------------------------------------------------------------- */
/* Grants                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Whether an entry of `sourceId` carrying `tags` is inside this grant.
 *
 * `tags` are the entry's own tags; a grant in `tags` mode matches on any
 * overlap, or on the entry having no tags at all when `includeUntagged` is set.
 * An entry whose tags are missing or malformed is treated as untagged, which is
 * what the vault screen shows for it too.
 */
export function grantAllows(
    grant: McpGrant,
    sourceId: string,
    tags: string[],
): boolean {
    if (grant.sourceId !== sourceId) return false;
    if (grant.mode === "all") return true;
    if (!tags.length) return grant.includeUntagged === true;
    return grant.tags?.some((tag) => tags.includes(tag)) ?? false;
}

/** The grant for a source, or `undefined` when the source is not readable. */
export const grantFor = (
    grants: readonly McpGrant[],
    sourceId: string,
): McpGrant | undefined => grants.find((grant) => grant.sourceId === sourceId);

/** Every source this credential may see, in grant order. */
export const grantedSources = (grants: readonly McpGrant[]) => [
    ...new Set(grants.map((grant) => grant.sourceId)),
];

/** The tags an entry carries, normalized; anything unusable reads as none. */
export const entryTags = (entry: { tags?: unknown }): string[] => {
    if (!Array.isArray(entry.tags)) return [];
    return entry.tags.filter(
        (tag): tag is string =>
            typeof tag === "string" && tag.trim().length > 0 && tag.length <= MAX_TAG_LENGTH,
    );
};

/* -------------------------------------------------------------------------- */
/* Last used                                                                  */
/* -------------------------------------------------------------------------- */

export const lastUsedKey = (id: string) => `${MCP_LAST_USED_PREFIX}${id}`;

const usedAt = (value: unknown): number | undefined => {
    if (typeof value === "number") return isPositiveInteger(value) ? value : undefined;
    if (typeof value !== "string" || !/^[1-9]\d{0,15}$/.test(value)) return undefined;
    const parsed = Number(value);
    return isPositiveInteger(parsed) ? parsed : undefined;
};

/**
 * Records that `id` was used at `at`, without reading or writing the credential.
 *
 * A failure is ignored: losing a timestamp must not refuse a tool call, and
 * the fix for that failure must not be a rewrite of the grants.
 */
export async function markCredentialUsed(kv: McpKV, id: string, at: number) {
    if (!isPositiveInteger(at)) return;
    try {
        await kv.put(lastUsedKey(id), String(at));
    } catch {
        /* see the comment above */
    }
}

/** Drops the timestamp when the credential itself is deleted. */
export async function forgetLastUsed(kv: McpKV, id: string) {
    try {
        await kv.delete(lastUsedKey(id));
    } catch {
        /* an orphan timestamp cannot authenticate */
    }
}

/** The timestamps for these credentials. Missing keys are simply absent. */
export async function readLastUsed(
    kv: McpKV,
    ids: readonly string[],
): Promise<Map<string, number>> {
    const found = new Map<string, number>();
    if (!ids.length) return found;
    const keys = ids.map(lastUsedKey);
    const take = (id: string, value: unknown) => {
        const at = usedAt(value);
        if (at !== undefined) found.set(id, at);
    };
    try {
        const bulk = await kv.get(keys, "text");
        for (const id of ids) take(id, bulk.get(lastUsedKey(id)));
        return found;
    } catch {
        /* A binding without bulk get still answers one key at a time. */
    }
    await Promise.all(
        ids.map(async (id) => {
            try {
                take(id, await kv.get(lastUsedKey(id), "text"));
            } catch {
                /* one missing timestamp does not hide the credential */
            }
        }),
    );
    return found;
}

/* -------------------------------------------------------------------------- */
/* Audit                                                                      */
/* -------------------------------------------------------------------------- */

/** Short enough to keep one key per event unique within a millisecond. */
const randomSuffix = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    return urlBase64(bytes);
};

/**
 * 16-digit space above any millisecond timestamp this deployment will store.
 * Subtracting `at` makes newer events sort first, so a bounded `list` returns
 * the recent log instead of the oldest keys.
 */
const AUDIT_INVERT = 9_000_000_000_000_000;
const AUDIT_PAGE = 1000;
/**
 * Legacy keys are `mcp:audit:{ms}:…` and sort oldest-first. Recovery reads at
 * most this many of them; it does not walk the namespace.
 */
const AUDIT_LEGACY_SCAN_CAP = 5000;

/**
 * Appends one audit event.
 *
 * The caller decides what a failure means: `get_code` and every other tool
 * treat an unwritable audit as a refusal (fail closed), because an unlogged
 * code handed out is exactly what the log exists to prevent. Nothing here
 * accepts a secret or a code — the event shape has no field for either, which
 * is the structural reason the log cannot contain one.
 */
export async function appendAudit(kv: McpKV, event: McpAuditEvent) {
    if (!isPositiveInteger(event.at) || event.at >= AUDIT_INVERT) throw unavailable();
    const inverted = String(AUDIT_INVERT - event.at).padStart(16, "0");
    // Leading 0 sorts these before legacy `mcp:audit:{ms}` keys (those start with 1).
    const key = `${MCP_AUDIT_PREFIX}0${inverted}:${randomSuffix()}`;
    try {
        await kv.put(key, JSON.stringify(event), { expirationTtl: AUDIT_TTL });
    } catch {
        throw unavailable();
    }
}

/** 90 days: long enough to answer "what was read", short enough to forget. */
export const AUDIT_TTL = 90 * 24 * 60 * 60;

const isAuditEvent = (value: unknown): value is McpAuditEvent =>
    asObject(value) &&
    isPositiveInteger(value.at) &&
    typeof value.credentialId === "string" &&
    typeof value.credentialName === "string" &&
    typeof value.tool === "string" &&
    (value.result === "ok" || value.result === "denied" || value.result === "error") &&
    (value.reason === undefined || typeof value.reason === "string") &&
    (value.entryId === undefined || typeof value.entryId === "string") &&
    (value.issuer === undefined || typeof value.issuer === "string") &&
    (value.account === undefined || typeof value.account === "string") &&
    (value.sourceId === undefined || typeof value.sourceId === "string");

/** Milliseconds encoded in an audit key, or `undefined` when the name is not one. */
const timestampFromAuditKey = (name: string): number | undefined => {
    if (!name.startsWith(MCP_AUDIT_PREFIX)) return undefined;
    const rest = name.slice(MCP_AUDIT_PREFIX.length);
    const newest = /^0(\d{16}):/.exec(rest);
    if (newest) {
        const at = AUDIT_INVERT - Number(newest[1]);
        return isPositiveInteger(at) ? at : undefined;
    }
    const legacy = /^(\d{10,16}):/.exec(rest);
    if (!legacy?.[1]) return undefined;
    const at = Number(legacy[1]);
    return isPositiveInteger(at) ? at : undefined;
};

/**
 * Lists up to `cap` audit keys under `prefix`.
 *
 * `list` has to be invoked on the namespace. A detached call
 * (`const list = kv.list; list()`) throws `Illegal invocation` on the
 * production binding, and swallowing that error is what made the settings
 * screen report an empty log after events had been written.
 */
async function listAuditKeys(
    kv: McpKV,
    prefix: string,
    cap: number,
): Promise<{ name: string; at: number }[]> {
    const list = kv.list;
    if (typeof list !== "function" || cap < 1) return [];
    const found: { name: string; at: number }[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    while (found.length < cap) {
        const page = await list.call(kv, {
            prefix,
            limit: Math.min(AUDIT_PAGE, cap - found.length),
            ...(cursor ? { cursor } : {}),
        });
        for (const key of page.keys) {
            const at = timestampFromAuditKey(key.name);
            if (at !== undefined) found.push({ name: key.name, at });
            if (found.length >= cap) break;
        }
        if (page.list_complete) break;
        if (seen.has(page.cursor)) break;
        seen.add(page.cursor);
        cursor = page.cursor;
    }
    return found;
}

/**
 * The most recent audit events, newest first.
 *
 * New keys sort newest-first, so the first `limit` of them are enough. Legacy
 * keys sort oldest-first; they are scanned only to fill a short page, and only
 * up to `AUDIT_LEGACY_SCAN_CAP`. Entries that do not parse are skipped, so one
 * bad write cannot make the settings screen unreadable. Without `list` the
 * admin sees nothing rather than a guess.
 */
export async function readAudit(kv: McpKV, limit: number): Promise<McpAuditEvent[]> {
    if (typeof kv.list !== "function") return [];
    const want = Math.min(
        Math.max(Number.isSafeInteger(limit) ? limit : 1, 1),
        AUDIT_PAGE,
    );
    let names: { name: string; at: number }[];
    try {
        const fresh = await listAuditKeys(kv, `${MCP_AUDIT_PREFIX}0`, want);
        names = fresh;
        if (fresh.length < want) {
            const legacy = await listAuditKeys(
                kv,
                `${MCP_AUDIT_PREFIX}1`,
                AUDIT_LEGACY_SCAN_CAP,
            );
            legacy.sort((a, b) => b.at - a.at);
            names = [...fresh, ...legacy.slice(0, want - fresh.length)];
        }
    } catch {
        return [];
    }
    const records = await Promise.all(
        names.map(async ({ name }) => {
            try {
                const value = await kv.get(name, "json");
                return isAuditEvent(value) ? value : undefined;
            } catch {
                return undefined;
            }
        }),
    );
    return records
        .filter((event): event is McpAuditEvent => event !== undefined)
        .sort((a, b) => b.at - a.at);
}

/* -------------------------------------------------------------------------- */
/* Creation                                                                   */
/* -------------------------------------------------------------------------- */

export interface NewCredentialInput {
    name: string;
    grants: McpGrant[];
    expiresInDays?: number;
}

export type NewCredentialResult =
    | { ok: true; credential: McpCredential; token: string }
    | { ok: false; reason: "invalid" | "limit" };

/**
 * Builds a record and files it. The token is in the result exactly once; no
 * other function in this Worker can produce it again.
 */
export async function createCredential(
    kv: McpKV,
    input: NewCredentialInput,
    now = Date.now(),
): Promise<NewCredentialResult> {
    const name = input.name.trim();
    if (!name.length || name.length > MAX_NAME_LENGTH) return { ok: false, reason: "invalid" };
    if (
        input.expiresInDays !== undefined &&
        (!Number.isSafeInteger(input.expiresInDays) ||
            input.expiresInDays < 1 ||
            input.expiresInDays > MAX_EXPIRY_DAYS)
    )
        return { ok: false, reason: "invalid" };
    const existing = await readCredentials(kv);
    // Revoked records still count while they are there: the ceiling bounds how
    // many rows the settings screen and the KV value can hold.
    if (existing.length >= MAX_CREDENTIALS) return { ok: false, reason: "limit" };
    const { token, tokenHash } = await issueToken();
    const credential: McpCredential = {
        id: crypto.randomUUID(),
        name,
        tokenHash,
        createdAt: now,
        ...(input.expiresInDays !== undefined && {
            expiresAt: now + input.expiresInDays * 24 * 60 * 60 * 1000,
        }),
        grants: input.grants,
    };
    await writeCredentials(kv, [...existing, credential]);
    return { ok: true, credential, token };
}

export const NAME_MAX_LENGTH = MAX_NAME_LENGTH;
export const EXPIRY_DAYS_MAX = MAX_EXPIRY_DAYS;
export const TOKEN_EXAMPLE_PREFIX = TOKEN_PREFIX;
export { LOCAL_SOURCE_ID };
export type { VaultOtp };
