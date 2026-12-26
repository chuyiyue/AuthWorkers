import { beforeEach, describe, expect, it } from "vitest";
import { createWorker, type WorkerEnv } from "../src/app";
import { base64, derivePassword, PASSWORD_ITERATIONS } from "../src/password";
import { issueSession, SESSION_COOKIE } from "../src/session";
import { sealVaultKey, WRAP_KEY } from "../src/vault-key";
import { adminSourceName } from "../src/mcp-admin";
import { createMcpHandler, TokenBucket } from "../src/mcp";
import {
    appendAudit,
    readAudit,
    MCP_AUDIT_PREFIX,
    MCP_CREDENTIALS_KEY,
    MCP_LAST_USED_PREFIX,
    MCP_PROTOCOL_VERSION,
} from "../src/mcp-store";
import { sealXChaCha20Poly1305 } from "../src/xchacha";
import type { VaultKV } from "../src/vault";

/**
 * The MCP surface, end to end: a real Worker dispatch, a real vault (entries
 * sealed with the same construction the browser uses) and a real credential.
 *
 * Everything here is synthetic. The session secret, the master key, the OTP
 * secrets and every code are fixture values; no account, no deployment and no
 * real code is involved, and nothing leaves the process.
 */

const ORIGIN = "https://worker.test";
const SECRET = "synthetic-mcp-session-secret";
const salt = new Uint8Array(16);
const hash = await derivePassword("synthetic login password", salt);
const cookie = `${SESSION_COOKIE}=${await issueSession("alone", SECRET)}`;

const VAULT_ID = "9a1c0f5e-0000-4000-8000-000000000001";
const MASTER_KEY = new Uint8Array(32).map((_, index) => index + 1);
const SOURCE = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e02";
/** A secret that appears nowhere in a response body, ever. */
const OTP_SECRET = "SyntheticMCPSecretValue";

const entryAad = (vaultId: string, id: string, revision: number) =>
    new TextEncoder().encode(
        JSON.stringify(["auth-workers:vault-entry", vaultId, id, revision, 1]),
    );

/** Seals one entry exactly the way `apps/auth/.../crypto.ts` does. */
function sealEntry(
    entry: Record<string, unknown> & { id: string },
    revision = 1,
) {
    const nonce = crypto.getRandomValues(new Uint8Array(24));
    const plaintext = new TextEncoder().encode(JSON.stringify(entry));
    const { ciphertext, tag } = sealXChaCha20Poly1305(
        MASTER_KEY,
        nonce,
        plaintext,
        entryAad(VAULT_ID, entry.id, revision),
    );
    return {
        ciphertext: base64(new Uint8Array([...ciphertext, ...tag])),
        nonce: base64(nonce),
    };
}

interface EntrySpec {
    id: string;
    partition: string;
    issuer: string;
    account: string;
    tags?: string[];
    trashedAt?: number;
    type?: "totp" | "hotp" | "steam";
    digits?: number;
    period?: number;
    counter?: number;
    secret?: string;
}

const entryKey = (partition: string, id: string) =>
    partition === "kv" ? `vault:entry:${id}` : `vault:source:${partition}:entry:${id}`;
const indexKey = (partition: string) =>
    partition === "kv" ? "vault:index" : `vault:source:${partition}:index`;

const ENTRIES: EntrySpec[] = [
    {
        id: "11111111-1111-4111-8111-111111111111",
        partition: "kv",
        issuer: "Example Mail",
        account: "mail@example.com",
        tags: ["work", "shared"],
    },
    {
        id: "22222222-2222-4222-8222-222222222222",
        partition: "kv",
        issuer: "Example Bank",
        account: "bank@example.com",
        tags: ["money"],
    },
    {
        id: "33333333-3333-4333-8333-333333333333",
        partition: "kv",
        issuer: "Untagged Service",
        account: "plain@example.com",
    },
    {
        id: "44444444-4444-4444-8444-444444444444",
        partition: "kv",
        issuer: "Trashed Service",
        account: "old@example.com",
        tags: ["work"],
        trashedAt: 1,
    },
    {
        id: "55555555-5555-4555-8555-555555555555",
        partition: SOURCE,
        issuer: "Mirrored Mail",
        account: "mirror@example.com",
        tags: ["work"],
    },
    {
        id: "66666666-6666-4666-8666-666666666666",
        partition: SOURCE,
        issuer: "Counter Service",
        account: "hotp@example.com",
        tags: ["money"],
        type: "hotp",
        counter: 3,
    },
    {
        id: "77777777-7777-4777-8777-777777777777",
        partition: SOURCE,
        issuer: "Steam Example",
        account: "steam@example.com",
        tags: ["games"],
        type: "steam",
        digits: 5,
    },
];

function memoryStore(entries: { name: string; metadata?: unknown; value?: string }[] = []) {
    const store = new Map<string, string>();
    for (const entry of entries) if (entry.value !== undefined) store.set(entry.name, entry.value);
    const getOne = (key: string, type?: string) => {
        const value = store.get(key);
        if (value === undefined) return null;
        return type === "json" ? (JSON.parse(value) as unknown) : value;
    };
    const kv: VaultKV = {
        get: (async (key: string | string[], type?: string) =>
            Array.isArray(key)
                ? new Map(key.map((id) => [id, getOne(id, type)]))
                : getOne(key, (type ?? "text") as string)) as VaultKV["get"],
        put: async (key, value) => {
            if (typeof value !== "string") throw new Error("Expected text");
            store.set(key, value);
        },
        delete: async (key) => {
            store.delete(key);
        },
        list: (async ({ prefix = "", cursor }: { prefix?: string; cursor?: string }) => {
            const names = [...store.keys()].filter((key) => key.startsWith(prefix)).sort();
            // Pages of two, so the audit reader's paging is exercised.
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
    return { store, kv };
}

/** A whole deployment: vault meta, index, key record and the entries above. */
type Fixture = Awaited<ReturnType<typeof makeFixture>>;

async function makeFixture(entries: EntrySpec[] = ENTRIES) {
    const partitioned = new Map<string, { id: string; revision: number; updatedAt: number }[]>();
    const { store, kv } = memoryStore();
    for (const spec of entries) {
        const stored = sealEntry({
            id: spec.id,
            issuer: spec.issuer,
            account: spec.account,
            secret: spec.secret ?? OTP_SECRET,
            type: spec.type ?? "totp",
            digits: spec.digits ?? 6,
            period: spec.period ?? 30,
            algorithm: "SHA1",
            ...(spec.counter !== undefined && { counter: spec.counter }),
            ...(spec.tags !== undefined && { tags: spec.tags }),
            ...(spec.trashedAt !== undefined && { trashedAt: spec.trashedAt }),
        });
        store.set(entryKey(spec.partition, spec.id), JSON.stringify({ ...stored, revision: 1, updatedAt: 1 }));
        const rows = partitioned.get(spec.partition) ?? [];
        rows.push({ id: spec.id, revision: 1, updatedAt: 1 });
        partitioned.set(spec.partition, rows);
    }
    for (const [partition, rows] of partitioned)
        store.set(indexKey(partition), JSON.stringify({ vaultRevision: 1, entries: rows }));
    store.set(
        "vault:meta",
        JSON.stringify({
            displayName: "Synthetic Vault",
            providers: [
                { id: SOURCE, type: "ente", displayName: "Mirror Account", mode: "mirror" },
            ],
            envelope: {
                version: 1,
                vaultId: VAULT_ID,
                ciphertext: base64(new Uint8Array(48)),
                nonce: base64(new Uint8Array(24)),
                kdf: {
                    algorithm: "argon2id",
                    salt: base64(new Uint8Array(16)),
                    opsLimit: 2,
                    memLimit: 64 * 1024 * 1024,
                },
            },
            schemaVersion: 1,
            createdAt: 1,
            migrated: { at: 1, by: "session" },
        }),
    );
    store.set(WRAP_KEY, JSON.stringify(await sealVaultKey(SECRET, VAULT_ID, MASTER_KEY)));
    const env: WorkerEnv = {
        APP_NAME: "onme",
        ALLOW_REGISTRATION: "false",
        ADMIN_PASSWORD_HASH: `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${base64(salt)}$${base64(new Uint8Array(hash))}`,
        SESSION_SECRET: SECRET,
        AUTH_KV: kv,
    };
    const worker = createWorker();

    const admin = async (
        path: string,
        method = "GET",
        data?: object,
        headers: Record<string, string> = {},
    ) => {
        const response = await worker.fetch(
            new Request(`${ORIGIN}/api/v1${path}`, {
                method,
                headers: {
                    Cookie: cookie,
                    Origin: ORIGIN,
                    "Content-Type": "application/json",
                    ...headers,
                },
                ...(data !== undefined && { body: JSON.stringify(data) }),
            }),
            env,
            {} as ExecutionContext,
        );
        return { status: response.status, body: (await response.json()) as never, headers: response.headers };
    };

    const mcp = async (
        body: unknown,
        options: { token?: string; method?: string; headers?: Record<string, string> } = {},
    ) => {
        const response = await worker.fetch(
            new Request(`${ORIGIN}/mcp`, {
                method: options.method ?? "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...(options.token && { Authorization: `Bearer ${options.token}` }),
                    ...options.headers,
                },
                ...(options.method === undefined || options.method === "POST"
                    ? { body: typeof body === "string" ? body : JSON.stringify(body) }
                    : {}),
            }),
            env,
            {} as ExecutionContext,
        );
        const text = await response.text();
        return {
            status: response.status,
            text,
            body: text.length ? (JSON.parse(text) as never) : undefined,
            headers: response.headers,
        };
    };

    return { env, store, kv, admin, mcp, worker };
}

const fixture = (entries?: EntrySpec[]): Promise<Fixture> => makeFixture(entries);

const rpc = (method: string, params?: unknown, id: number | string = 1) => ({
    jsonrpc: "2.0",
    id,
    method,
    ...(params !== undefined && { params }),
});

/** Turns MCP on and creates a credential; returns the token and its id. */
async function authorize(
    fixture: Fixture,
    grants: unknown,
    name = "Synthetic client",
) {
    expect((await fixture.admin("/mcp", "PUT", { enabled: true })).status).toBe(200);
    const created = await fixture.admin("/mcp/credentials", "POST", { name, grants });
    expect(created.status).toBe(201);
    const data = created.body as unknown as {
        data: { token: string; credential: { id: string } };
    };
    return { token: data.data.token, id: data.data.credential.id };
}

const toolResultOf = (body: unknown) =>
    (
        body as {
            result: { structuredContent: unknown; isError: boolean; content: { text: string }[] };
        }
    ).result;

describe("POST /mcp protocol", () => {
    let f: Fixture;
    beforeEach(async () => {
        f = await fixture();
    });

    it("initializes with the requested revision and advertises tools", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(
            rpc("initialize", {
                protocolVersion: "2025-03-26",
                capabilities: {},
                clientInfo: { name: "synthetic", version: "1" },
            }),
            { token },
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(response.body).toMatchObject({
            jsonrpc: "2.0",
            id: 1,
            result: {
                protocolVersion: "2025-03-26",
                capabilities: { tools: { listChanged: false } },
                serverInfo: { name: "onme" },
            },
        });
    });

    it("falls back to the current revision for an unknown one", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(
            rpc("initialize", { protocolVersion: "1999-01-01" }),
            { token },
        );
        expect(
            (response.body as unknown as { result: { protocolVersion: string } }).result
                .protocolVersion,
        ).toBe("2025-06-18");
    });

    it("acknowledges notifications with 202 and no body", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(
            { jsonrpc: "2.0", method: "notifications/initialized" },
            { token },
        );
        expect(response.status).toBe(202);
        expect(response.text).toBe("");
    });

    it("answers ping", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(rpc("ping"), { token });
        expect(response.body).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    });

    it("lists only read-only tools, with schemas", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(rpc("tools/list"), { token });
        const tools = (response.body as unknown as { result: { tools: { name: string; inputSchema: unknown; annotations: { readOnlyHint: boolean } }[] } })
            .result.tools;
        expect(tools.map((tool) => tool.name).sort()).toEqual([
            "get_code",
            "list_entries",
            "list_sources",
            "list_tags",
        ]);
        for (const tool of tools) {
            expect(tool.annotations.readOnlyHint).toBe(true);
            expect(tool.inputSchema).toBeTruthy();
        }
    });

    it("refuses GET and DELETE with 405 and an Allow header", async () => {
        for (const method of ["GET", "DELETE"]) {
            const response = await f.mcp(null, { method });
            expect(response.status).toBe(405);
            expect(response.headers.get("Allow")).toBe("POST");
        }
    });

    it("refuses a batch array and an unknown method", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const batch = await f.mcp([rpc("ping")], { token });
        expect(batch.body).toMatchObject({ error: { code: -32600 } });
        const unknown = await f.mcp(rpc("resources/list"), { token });
        expect(unknown.body).toMatchObject({ id: 1, error: { code: -32601 } });
    });

    it("refuses a cross-origin Origin header", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(rpc("ping"), {
            token,
            headers: { Origin: "https://elsewhere.test" },
        });
        expect(response.status).toBe(403);
    });

    it("refuses a body over 64 KB", async () => {
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(
            { jsonrpc: "2.0", id: 1, method: "ping", params: { pad: "x".repeat(70_000) } },
            { token },
        );
        expect(response.status).toBe(413);
    });
});

describe("authentication and the switch", () => {
    it("answers 401 with a challenge for a missing, wrong, unknown or revoked token", async () => {
        const f = await fixture();
        // Disabled is 403 before authentication is even considered.
        expect((await f.mcp(rpc("ping"))).status).toBe(403);
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);

        const anonymous = await f.mcp(rpc("ping"));
        expect(anonymous.status).toBe(401);
        expect(anonymous.headers.get("WWW-Authenticate")).toContain("Bearer");

        const forged = await f.mcp(rpc("ping"), { token: "onme_mcp_" + "A".repeat(43) });
        expect(forged.status).toBe(401);

        const malformed = await f.mcp(rpc("ping"), { token: "not-a-token" });
        expect(malformed.status).toBe(401);

        expect((await f.mcp(rpc("ping"), { token })).status).toBe(200);
        expect((await f.admin(`/mcp/credentials/${id}`, "DELETE")).status).toBe(200);
        expect((await f.mcp(rpc("ping"), { token })).status).toBe(401);
    });

    it("answers 403 once the switch is off, and keeps the admin API usable", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        expect((await f.mcp(rpc("ping"), { token })).status).toBe(200);
        expect((await f.admin("/mcp", "PUT", { enabled: false })).status).toBe(200);
        expect((await f.mcp(rpc("ping"), { token })).status).toBe(403);
        const settings = await f.admin("/mcp");
        expect(settings.status).toBe(200);
        expect((settings.body as unknown as { data: { enabled: boolean } }).data.enabled).toBe(false);
    });

    it("refuses an expired credential", async () => {
        const f = await fixture();
        expect((await f.admin("/mcp", "PUT", { enabled: true })).status).toBe(200);
        const created = await f.admin("/mcp/credentials", "POST", {
            name: "Short lived",
            grants: [{ sourceId: "kv", mode: "all" }],
            expiresInDays: 1,
        });
        const token = (created.body as unknown as { data: { token: string } }).data.token;
        // Move the record's expiry into the past, which is what a real clock
        // does after the day passes.
        const records = JSON.parse(f.store.get(MCP_CREDENTIALS_KEY)!) as { expiresAt: number }[];
        records[0]!.expiresAt = Date.now() - 1000;
        f.store.set(MCP_CREDENTIALS_KEY, JSON.stringify(records));
        expect((await f.mcp(rpc("ping"), { token })).status).toBe(401);
    });

    it("stores only the hash, never the token", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        expect(token.startsWith("onme_mcp_")).toBe(true);
        for (const value of f.store.values()) expect(value.includes(token)).toBe(false);
        expect(f.store.get(MCP_CREDENTIALS_KEY)).toContain("tokenHash");
        expect(f.store.get(MCP_CREDENTIALS_KEY)).not.toContain(token);
    });
});

describe("permission model", () => {
    it("shows only granted sources in list_sources", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [{ sourceId: SOURCE, mode: "tags", tags: ["work"] }]);
        const sources = toolResultOf((await f.mcp(rpc("tools/call", { name: "list_sources", arguments: {} }), { token })).body)
            .structuredContent as { sourceId: string; name: string; grant: { mode: string } }[];
        expect(sources.map((source) => source.sourceId)).toEqual([SOURCE]);
        expect(sources[0]).toMatchObject({
            name: "Mirror Account",
            grant: { mode: "tags", tags: ["work"] },
        });
    });

    it("applies tags grants, includeUntagged and the trash rule", async () => {
        const f = await fixture();
        const tagged = await authorize(f, [{ sourceId: "kv", mode: "tags", tags: ["work"] }], "tagged");
        const listed = toolResultOf(
            (await f.mcp(rpc("tools/call", { name: "list_entries", arguments: {} }), { token: tagged.token })).body,
        ).structuredContent as { entries: { id: string }[] };
        // "Example Mail" carries work; "Trashed Service" carries work but is in
        // the trash; nothing else in kv matches.
        expect(listed.entries.map((entry) => entry.id)).toEqual(["11111111-1111-4111-8111-111111111111"]);

        const untagged = await authorize(
            f,
            [{ sourceId: "kv", mode: "tags", tags: ["money"], includeUntagged: true }],
            "untagged",
        );
        const withUntagged = toolResultOf(
            (await f.mcp(rpc("tools/call", { name: "list_entries", arguments: {} }), { token: untagged.token })).body,
        ).structuredContent as { entries: { id: string }[] };
        expect(withUntagged.entries.map((entry) => entry.id).sort()).toEqual([
            "22222222-2222-4222-8222-222222222222",
            "33333333-3333-4333-8333-333333333333",
        ]);
    });

    it("answers not-found for an entry outside the grant, in the trash or absent", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "tags", tags: ["work"] }]);
        const call = async (entryId: string) =>
            toolResultOf(
                (await f.mcp(rpc("tools/call", { name: "get_code", arguments: { entryId } }), { token })).body,
            );
        const allowed = await call("11111111-1111-4111-8111-111111111111");
        expect(allowed.isError).toBe(false);
        expect((allowed.structuredContent as { code: string }).code).toMatch(/^\d{6}$/);

        const outside = await call("22222222-2222-4222-8222-222222222222");
        const trashed = await call("44444444-4444-4444-8444-444444444444");
        const unknown = await call("99999999-9999-4999-8999-999999999999");
        const otherPartition = await call("55555555-5555-4555-8555-555555555555");
        for (const refused of [outside, trashed, unknown, otherPartition]) {
            expect(refused.isError).toBe(true);
            expect(JSON.stringify(refused)).toBe(JSON.stringify(unknown));
        }
        expect(unknown.content[0]!.text).toBe("Entry not found");
    });

    it("ignores the entry's own sourceId field and trusts the partition", async () => {
        const f = await fixture([
            {
                ...ENTRIES[1]!,
                // The plaintext claims to belong to the mirror; the partition
                // is "kv", so a grant for the mirror must not reach it.
            },
        ]);
        const { token } = await authorize(f, [{ sourceId: SOURCE, mode: "all" }]);
        const result = toolResultOf(
            (
                await f.mcp(
                    rpc("tools/call", {
                        name: "get_code",
                        arguments: { entryId: "22222222-2222-4222-8222-222222222222" },
                    }),
                    { token },
                )
            ).body,
        );
        expect(result.isError).toBe(true);
    });

    it("keeps list_entries to metadata and counts tags per source", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [
            { sourceId: "kv", mode: "all" },
            { sourceId: SOURCE, mode: "all" },
        ]);
        const listed = toolResultOf(
            (await f.mcp(rpc("tools/call", { name: "list_entries", arguments: {} }), { token })).body,
        );
        const entries = (listed.structuredContent as { entries: Record<string, unknown>[] }).entries;
        expect(entries.length).toBe(6);
        for (const entry of entries) {
            expect(Object.keys(entry).sort()).toEqual([
                "account",
                "digits",
                "id",
                "issuer",
                "period",
                "sourceId",
                "tags",
                "type",
            ]);
            expect(JSON.stringify(entry)).not.toContain(OTP_SECRET);
            expect(JSON.stringify(entry)).not.toContain("secret");
            expect(JSON.stringify(entry)).not.toContain("code");
        }

        const tags = toolResultOf(
            (await f.mcp(rpc("tools/call", { name: "list_tags", arguments: {} }), { token })).body,
        ).structuredContent as { sourceId: string; tag: string; count: number }[];
        // Sorted by source id, then count, then tag; compared as a set here so
        // the assertion does not depend on how a uuid sorts.
        expect(
            tags.map((row) => `${row.sourceId}/${row.tag}/${row.count}`).sort(),
        ).toEqual([
            `${SOURCE}/games/1`,
            `${SOURCE}/money/1`,
            `${SOURCE}/work/1`,
            "kv/money/1",
            "kv/shared/1",
            "kv/work/1",
        ].sort());

        const filtered = toolResultOf(
            (
                await f.mcp(
                    rpc("tools/call", { name: "list_entries", arguments: { query: "mirror", limit: 5 } }),
                    { token },
                )
            ).body,
        ).structuredContent as { entries: { id: string }[] };
        expect(filtered.entries.map((entry) => entry.id)).toEqual([
            "55555555-5555-4555-8555-555555555555",
        ]);
    });

    it("returns codes for totp, hotp previews and steam, never the secret", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [
            { sourceId: "kv", mode: "all" },
            { sourceId: SOURCE, mode: "all" },
        ]);
        const totp = toolResultOf(
            (
                await f.mcp(
                    rpc("tools/call", {
                        name: "get_code",
                        arguments: { entryId: "11111111-1111-4111-8111-111111111111" },
                    }),
                    { token },
                )
            ).body,
        );
        const totpCode = totp.structuredContent as Record<string, unknown>;
        expect(Object.keys(totpCode).sort()).toEqual([
            "account",
            "code",
            "id",
            "issuer",
            "nextCode",
            "secondsRemaining",
            "sourceId",
            "type",
        ]);
        expect(totpCode.code).toMatch(/^\d{6}$/);
        expect(totpCode.nextCode).toMatch(/^\d{6}$/);
        expect(totp.content[0]!.text).toBe(JSON.stringify(totpCode));

        const hotp = toolResultOf(
            (
                await f.mcp(
                    rpc("tools/call", {
                        name: "get_code",
                        arguments: { entryId: "66666666-6666-4666-8666-666666666666" },
                    }),
                    { token },
                )
            ).body,
        ).structuredContent as Record<string, unknown>;
        expect(hotp.counter).toBe(3);
        expect(hotp.code).toMatch(/^\d{6}$/);
        expect(hotp.nextCode).toMatch(/^\d{6}$/);
        // The counter is echoed, never advanced or stored.
        expect(JSON.parse(f.store.get(entryKey(SOURCE, "66666666-6666-4666-8666-666666666666"))!).revision).toBe(1);

        const steam = toolResultOf(
            (
                await f.mcp(
                    rpc("tools/call", {
                        name: "get_code",
                        arguments: { entryId: "77777777-7777-4777-8777-777777777777" },
                    }),
                    { token },
                )
            ).body,
        ).structuredContent as Record<string, unknown>;
        expect(steam.code).toMatch(/^[23456789BCDFGHJKMNPQRTVWXY]{5}$/);

        for (const value of [totpCode, hotp, steam])
            expect(JSON.stringify(value)).not.toContain(OTP_SECRET);
    });
});

describe("audit", () => {
    it("records who read what, and never a secret or a code", async () => {
        const f = await fixture();
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const code = toolResultOf(
            (
                await f.mcp(
                    rpc("tools/call", {
                        name: "get_code",
                        arguments: { entryId: "11111111-1111-4111-8111-111111111111" },
                    }),
                    { token },
                )
            ).body,
        ).structuredContent as { code: string; nextCode: string };
        const settings = await f.admin("/mcp");
        const audit = (settings.body as unknown as { data: { audit: Record<string, unknown>[] } }).data.audit;
        expect(audit.length).toBeGreaterThan(0);
        const codeEvent = audit.find((event) => event.tool === "get_code");
        expect(codeEvent).toMatchObject({
            credentialId: id,
            credentialName: "Synthetic client",
            result: "ok",
            issuer: "Example Mail",
            account: "mail@example.com",
            sourceId: "kv",
        });
        const serialized = JSON.stringify(audit);
        expect(serialized).not.toContain(OTP_SECRET);
        expect(serialized).not.toContain(code.code);
        expect(serialized).not.toContain(code.nextCode);
        expect(serialized).not.toContain(token);
        // Management actions are recorded too.
        expect(audit.some((event) => event.tool === "mcp.enable")).toBe(true);
        expect(audit.some((event) => event.tool === "mcp.credential.create")).toBe(true);
    });

    it.each(["list_sources", "list_tags", "list_entries", "get_code"])(
        "withholds %s results when the audit write fails",
        async (name) => {
            const f = await fixture();
            const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
            const original = f.kv.put;
            f.kv.put = async (key, value, options) => {
                if (key.startsWith(MCP_AUDIT_PREFIX)) throw new Error("Synthetic audit failure");
                return original(key, value, options);
            };
            const args = name === "get_code" ? { entryId: ENTRIES[0]!.id } : {};
            const response = await f.mcp(rpc("tools/call", { name, arguments: args }), { token });
            expect(toolResultOf(response.body)).toEqual({
                isError: true,
                structuredContent: { error: "audit_unavailable" },
                content: [{ type: "text", text: "The audit log could not be written, so this call was refused" }],
            });
        },
    );

    const auditOf = (body: unknown) =>
        (body as { data: { audit: Record<string, unknown>[] } }).data.audit;
    const credentialsOf = (body: unknown) =>
        (
            body as {
                data: {
                    credentials: {
                        id: string;
                        lastUsedAt?: number;
                        grants: { sourceId: string; mode: string }[];
                    }[];
                };
            }
        ).data.credentials;

    it.each([
        { name: "untrusted-name", args: {}, tool: "tools/call", reason: "unknown_tool" },
        { name: "list_sources", args: null, tool: "list_sources", reason: "invalid_params" },
        { name: "list_tags", args: ["untrusted-value"], tool: "list_tags", reason: "invalid_params" },
    ])("audits rejected $name without recording caller input", async ({ name, args, tool, reason }) => {
        const f = await fixture();
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const response = await f.mcp(rpc("tools/call", { name, arguments: args }), { token });
        expect(response.body).toMatchObject({ error: { code: -32602 } });
        const at = Number(f.store.get(MCP_LAST_USED_PREFIX + id));
        expect(at).toBeGreaterThan(0);
        const events = auditOf((await f.admin("/mcp")).body).filter(e => e.credentialId === id);
        expect(events).toEqual([{
            at, credentialId: id, credentialName: "Synthetic client", tool, result: "denied", reason,
        }]);
    });

    it("merges lastUsed by maximum on GET and PUT even without bulk reads", async () => {
        const f = await fixture();
        const { id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const records = JSON.parse(f.store.get(MCP_CREDENTIALS_KEY)!);
        records[0].lastUsedAt = 200;
        f.store.set(MCP_CREDENTIALS_KEY, JSON.stringify(records));
        const get = f.kv.get.bind(f.kv);
        f.kv.get = (async (key: string, type: "text") => {
            if (Array.isArray(key) && key[0]?.startsWith(MCP_LAST_USED_PREFIX))
                throw new Error("No bulk timestamp reads");
            return get(key, type);
        }) as VaultKV["get"];
        for (const recorded of [100, 300]) {
            f.store.set(MCP_LAST_USED_PREFIX + id, String(recorded));
            const lastUsedAt = Math.max(200, recorded);
            expect(credentialsOf((await f.admin("/mcp")).body)[0]?.lastUsedAt).toBe(lastUsedAt);
            const updated = await f.admin("/mcp/credentials/" + id, "PUT", { name: "Renamed" });
            expect(updated.body).toMatchObject({ data: { credential: { lastUsedAt } } });
        }
    });

    it("fills only remaining slots from the newest legacy pages", async () => {
        const { kv, store } = memoryStore();
        const event = { credentialId: "id", credentialName: "client", tool: "list_tags", result: "ok" } as const;
        const base = 1700000000000;
        for (const at of [base, base + 1, base + 2, base + 3])
            store.set(MCP_AUDIT_PREFIX + at + ":old", JSON.stringify({ ...event, at }));
        for (const at of [base + 4, base + 6, base + 5]) await appendAudit(kv, { ...event, at });
        const offsets = async (limit: number) => (await readAudit(kv, limit)).map(e => e.at - base);
        expect(await offsets(5)).toEqual([6, 5, 4, 3, 2]);
        expect(await offsets(2)).toEqual([6, 5]);
    });

    it("records each tool call, including a failed get_code, and moves lastUsed", async () => {
        const f = await fixture();
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const call = (name: string, args: Record<string, unknown> = {}) =>
            f.mcp(rpc("tools/call", { name, arguments: args }), { token });

        // Protocol chatter must not fill the log or flip the unused badge.
        await f.mcp(
            rpc("initialize", {
                protocolVersion: "2025-06-18",
                capabilities: {},
                clientInfo: { name: "synthetic", version: "0" },
            }),
            { token },
        );
        await f.mcp(rpc("ping"), { token });
        await f.mcp(rpc("tools/list"), { token });
        await f.mcp({ jsonrpc: "2.0", method: "notifications/initialized" }, { token });
        const beforeTools = await f.admin("/mcp");
        const handshake = auditOf(beforeTools.body).filter((event) =>
            ["initialize", "ping", "tools/list", "notifications/initialized"].includes(String(event.tool)),
        );
        expect(handshake).toEqual([]);
        expect(credentialsOf(beforeTools.body)[0]?.lastUsedAt).toBeUndefined();

        const listed = await call("list_sources");
        const tags = await call("list_tags");
        const entries = await call("list_entries");
        const codeResponse = await call("get_code", {
            entryId: "11111111-1111-4111-8111-111111111111",
        });
        const missing = await call("get_code", {
            entryId: "99999999-9999-4999-8999-999999999999",
        });
        const badArgs = await call("list_entries", { limit: 0 });
        expect(toolResultOf(listed.body).isError).toBe(false);
        expect(toolResultOf(tags.body).isError).toBe(false);
        expect(toolResultOf(entries.body).isError).toBe(false);
        const code = toolResultOf(codeResponse.body).structuredContent as {
            code: string;
            nextCode: string;
        };
        expect(code.code).toMatch(/^\d{6}$/);
        expect(toolResultOf(missing.body).isError).toBe(true);
        expect(toolResultOf(badArgs.body).isError).toBe(true);

        const settings = await f.admin("/mcp");
        const audit = auditOf(settings.body);
        for (const tool of ["list_sources", "list_tags", "list_entries", "get_code"]) {
            expect(audit.some((event) => event.tool === tool && event.result === "ok")).toBe(true);
        }
        expect(audit.find((event) => event.tool === "get_code" && event.result === "ok")).toMatchObject({
            credentialId: id,
            credentialName: "Synthetic client",
            issuer: "Example Mail",
            account: "mail@example.com",
            sourceId: "kv",
        });
        expect(
            audit.find((event) => event.tool === "get_code" && event.result === "denied"),
        ).toMatchObject({ credentialId: id, reason: "not_found" });
        expect(
            audit.find((event) => event.tool === "list_entries" && event.result === "denied"),
        ).toMatchObject({ reason: "invalid_params" });

        const serialized = JSON.stringify(audit);
        expect(serialized).not.toContain(OTP_SECRET);
        expect(serialized).not.toContain(code.code);
        expect(serialized).not.toContain(code.nextCode);
        expect(serialized).not.toContain(token);
        expect(serialized).not.toMatch(/nextCode|secret|tokenHash/);

        const credential = credentialsOf(settings.body).find((row) => row.id === id);
        expect(credential?.lastUsedAt).toEqual(expect.any(Number));
        expect(credential!.lastUsedAt!).toBeGreaterThan(Date.now() - 60_000);
        // The use is not written back into the credential record, so a concurrent
        // grant edit cannot be overwritten by the timestamp.
        const stored = JSON.parse(f.store.get(MCP_CREDENTIALS_KEY)!) as {
            id: string;
            lastUsedAt?: number;
            grants: { mode: string }[];
        }[];
        expect(stored.find((row) => row.id === id)?.lastUsedAt).toBeUndefined();
        expect(stored.find((row) => row.id === id)?.grants).toEqual([{ sourceId: "kv", mode: "all" }]);
        expect(f.store.get(`${MCP_LAST_USED_PREFIX}${id}`)).toBe(String(credential!.lastUsedAt));

        const auditPut = f.kv.put;
        const puts: { key: string; options?: { expirationTtl?: number } }[] = [];
        f.kv.put = async (key, value, options) => {
            puts.push({ key: String(key), options });
            return auditPut(key, value, options);
        };
        await call("list_sources");
        expect(puts.find((put) => put.key.startsWith(MCP_AUDIT_PREFIX))?.options).toEqual({
            expirationTtl: 90 * 24 * 60 * 60,
        });
    });

    it("still lists events when KV list throws unless it is called as a method", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        await f.mcp(rpc("tools/call", { name: "list_sources", arguments: {} }), { token });
        const bound = f.kv.list!.bind(f.kv);
        f.kv.list = function (this: unknown, options) {
            if (this !== f.kv) throw new TypeError("Illegal invocation");
            return bound(options);
        } as typeof f.kv.list;
        const settings = await f.admin("/mcp");
        expect(auditOf(settings.body).some((event) => event.tool === "list_sources")).toBe(true);
    });

    it("reads a legacy ascending audit key next to a newest-first key", async () => {
        const f = await fixture();
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const at = Date.now() - 60_000;
        f.store.set(
            `${MCP_AUDIT_PREFIX}${at}:legacy01`,
            JSON.stringify({
                at,
                credentialId: id,
                credentialName: "Synthetic client",
                tool: "list_tags",
                result: "ok",
            }),
        );
        await f.mcp(rpc("tools/call", { name: "list_sources", arguments: {} }), { token });
        const audit = auditOf((await f.admin("/mcp")).body);
        expect(audit.some((event) => event.tool === "list_tags" && event.at === at)).toBe(true);
        expect(audit.some((event) => event.tool === "list_sources")).toBe(true);
    });

    it("does not put the old grants back when a grant edit lands during lastUsed", async () => {
        const f = await fixture();
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const original = f.kv.put.bind(f.kv);
        f.kv.put = async (key, value, options) => {
            if (String(key).startsWith(MCP_LAST_USED_PREFIX)) {
                const records = JSON.parse(f.store.get(MCP_CREDENTIALS_KEY)!) as {
                    grants: unknown;
                }[];
                records[0]!.grants = [{ sourceId: SOURCE, mode: "all" }];
                f.store.set(MCP_CREDENTIALS_KEY, JSON.stringify(records));
            }
            return original(key, value, options);
        };
        expect(
            (await f.mcp(rpc("tools/call", { name: "list_sources", arguments: {} }), { token })).status,
        ).toBe(200);
        const credential = credentialsOf((await f.admin("/mcp")).body).find((row) => row.id === id);
        expect(credential?.grants).toEqual([{ sourceId: SOURCE, mode: "all" }]);
        expect(credential?.lastUsedAt).toEqual(expect.any(Number));
    });

    it("drops the lastUsed key when the credential is deleted", async () => {
        const f = await fixture();
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        await f.mcp(rpc("tools/call", { name: "list_sources", arguments: {} }), { token });
        expect(f.store.has(`${MCP_LAST_USED_PREFIX}${id}`)).toBe(true);
        expect((await f.admin(`/mcp/credentials/${id}`, "DELETE")).status).toBe(200);
        expect(f.store.has(`${MCP_LAST_USED_PREFIX}${id}`)).toBe(false);
    });
});

describe("rate limiting", () => {
    it("refuses a credential's 61st call in a minute", async () => {
        const f = await fixture();
        const { token } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        for (let index = 0; index < 60; index++)
            expect((await f.mcp(rpc("ping", undefined, index), { token })).status).toBe(200);
        const limited = await f.mcp(rpc("ping"));
        // No token is a 401 before any bucket is charged; the credential's own
        // bucket is what the next call tests.
        expect(limited.status).toBe(401);
        const refused = await f.mcp(rpc("ping"), { token });
        expect(refused.status).toBe(429);
        expect(refused.headers.get("Retry-After")).toBe("60");
    });

    it("refills a bucket over time", () => {
        let now = 0;
        const bucket = new TokenBucket(2, 60_000, () => now);
        expect(bucket.take("a")).toBe(true);
        expect(bucket.take("a")).toBe(true);
        expect(bucket.take("a")).toBe(false);
        now += 30_000;
        expect(bucket.take("a")).toBe(true);
        expect(bucket.take("a")).toBe(false);
        // A different key has its own bucket.
        expect(bucket.take("b")).toBe(true);
    });

    it("throttles repeated bad tokens per address", async () => {
        const handler = createMcpHandler();
        const f = await fixture();
        await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        let status = 0;
        for (let index = 0; index < 40; index++) {
            const response = await handler(
                new Request(`${ORIGIN}/mcp`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: "Bearer onme_mcp_" + "B".repeat(43),
                        "CF-Connecting-IP": "198.51.100.7",
                    },
                    body: JSON.stringify(rpc("ping")),
                }),
                { kv: f.kv, secrets: { current: SECRET }, now: Date.now() },
            );
            status = response.status;
            if (status === 429) break;
        }
        expect(status).toBe(429);
    });
});

describe("damaged storage fails closed", () => {
    it("answers 503 rather than resetting a damaged credential list", async () => {
        const f = await fixture();
        await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        f.store.set(MCP_CREDENTIALS_KEY, JSON.stringify([{ id: "nope" }]));
        const response = await f.mcp(rpc("ping"), { token: "onme_mcp_" + "C".repeat(43) });
        expect(response.status).toBe(503);
        expect((response.body as unknown as { error: { code: string } }).error.code).toBe("MCP_CONFIG_DAMAGED");
        const settings = await f.admin("/mcp");
        expect(settings.status).toBe(503);
    });
});

describe("admin API", () => {
    it("requires a session and a same-origin write", async () => {
        const f = await fixture();
        const anonymous = await f.worker.fetch(
            new Request(`${ORIGIN}/api/v1/mcp`),
            f.env,
            {} as ExecutionContext,
        );
        expect(anonymous.status).toBe(401);
        const crossOrigin = await f.admin("/mcp", "PUT", { enabled: true }, { Origin: "https://elsewhere.test" });
        expect(crossOrigin.status).toBe(403);
        const crossOriginPost = await f.admin(
            "/mcp/credentials",
            "POST",
            { name: "x", grants: [] },
            { Origin: "https://elsewhere.test" },
        );
        expect(crossOriginPost.status).toBe(403);
    });

    it("lists sources, tags and an empty credential list", async () => {
        const f = await fixture();
        const settings = await f.admin("/mcp");
        const data = (settings.body as unknown as {
            data: {
                enabled: boolean;
                credentials: unknown[];
                sources: { sourceId: string; name: string; tags: string[]; readable: boolean; entryCount: number }[];
                audit: unknown[];
            };
        }).data;
        expect(data.enabled).toBe(false);
        expect(data.credentials).toEqual([]);
        expect(data.sources.map((source) => source.sourceId)).toEqual(["kv", SOURCE]);
        const local = data.sources[0]!;
        expect(local.name).toBe("Synthetic Vault");
        expect(local.entryCount).toBe(4);
        expect(local.tags).toEqual(["money", "shared", "work"]);
        expect(local.readable).toBe(true);
    });

    it("validates grants and never returns a hash or a token in the list", async () => {
        const f = await fixture();
        expect((await f.admin("/mcp", "PUT", { enabled: true })).status).toBe(200);
        const badSource = await f.admin("/mcp/credentials", "POST", {
            name: "x",
            grants: [{ sourceId: "not-a-source", mode: "all" }],
        });
        expect(badSource.status).toBe(400);
        const badMode = await f.admin("/mcp/credentials", "POST", {
            name: "x",
            grants: [{ sourceId: "kv", mode: "some" }],
        });
        expect(badMode.status).toBe(400);
        const emptyTags = await f.admin("/mcp/credentials", "POST", {
            name: "x",
            grants: [{ sourceId: "kv", mode: "tags", tags: [] }],
        });
        expect(emptyTags.status).toBe(400);

        const created = await f.admin("/mcp/credentials", "POST", {
            name: "Reader",
            grants: [{ sourceId: "kv", mode: "tags", tags: ["work", "work"] }],
        });
        expect(created.status).toBe(201);
        const list = await f.admin("/mcp");
        const serialized = JSON.stringify(list.body);
        expect(serialized).not.toContain("tokenHash");
        expect(serialized).not.toContain("onme_mcp_");
        const credentials = (list.body as unknown as { data: { credentials: { grants: { tags: string[] } }[] } }).data
            .credentials;
        expect(credentials[0]!.grants).toEqual([{ sourceId: "kv", mode: "tags", tags: ["work"], includeUntagged: false }]);
    });

    it("updates grants without changing the token, and deletes the record", async () => {
        const f = await fixture();
        const { token, id } = await authorize(f, [{ sourceId: "kv", mode: "all" }]);
        const updated = await f.admin(`/mcp/credentials/${id}`, "PUT", {
            grants: [{ sourceId: SOURCE, mode: "all" }],
        });
        expect(updated.status).toBe(200);
        expect(
            (updated.body as unknown as { data: { credential: { grants: { sourceId: string }[] } } }).data.credential
                .grants[0]!.sourceId,
        ).toBe(SOURCE);
        // The token still works, and now only the mirror is visible.
        const sources = toolResultOf(
            (await f.mcp(rpc("tools/call", { name: "list_sources", arguments: {} }), { token })).body,
        ).structuredContent as { sourceId: string }[];
        expect(sources.map((source) => source.sourceId)).toEqual([SOURCE]);

        expect((await f.admin(`/mcp/credentials/${id}`, "DELETE")).status).toBe(200);
        expect((await f.mcp(rpc("ping"), { token })).status).toBe(401);
        expect((await f.admin(`/mcp/credentials/${id}`, "DELETE")).status).toBe(404);
    });

    it("marks a display source unreadable", async () => {
        const f = await fixture();
        const meta = JSON.parse(f.store.get("vault:meta")!) as { providers: { mode: string }[] };
        meta.providers[0]!.mode = "display";
        f.store.set("vault:meta", JSON.stringify(meta));
        const settings = await f.admin("/mcp");
        const sources = (settings.body as unknown as { data: { sources: { sourceId: string; readable: boolean; tags: string[] }[] } })
            .data.sources;
        const mirror = sources.find((source) => source.sourceId === SOURCE)!;
        expect(mirror.readable).toBe(false);
        expect(mirror.tags).toEqual([]);
    });

    it("names a source from its label and never returns the account email", async () => {
        const f = await fixture();
        const email = "bound.account@example.com";
        const secret = "synthetic-webdav-secret";
        patchMeta(f, (meta) => {
            const providers = meta.providers as { displayName: string; note?: string }[];
            providers[0]!.displayName = email;
            providers[0]!.note = "柜台";
            meta.settings = sealSettings({
                sourceLabels: { [SOURCE]: { name: "个人" } },
                webDav: {
                    url: "https://dav.example",
                    username: "u",
                    password: secret,
                },
            });
        });
        const settings = await f.admin("/mcp");
        expect(settings.status).toBe(200);
        const body = JSON.stringify(settings.body);
        expect(body).not.toContain(email);
        expect(body).not.toContain(secret);
        const sources = sourcesOf(settings.body);
        expect(sources.find((source) => source.sourceId === "kv")!.name).toBe(
            "Synthetic Vault",
        );
        expect(sources.find((source) => source.sourceId === SOURCE)!.name).toBe("个人");
    });

    it("falls back to a note, then the default name, when the label is missing", async () => {
        const f = await fixture();
        const email = "bound.account@example.com";
        patchMeta(f, (meta) => {
            const providers = meta.providers as { displayName: string; note?: string }[];
            providers[0]!.displayName = email;
            meta.settings = sealSettings({
                sourceLabels: { [SOURCE]: { note: "旧备注" } },
            });
        });
        expect(sourcesOf((await f.admin("/mcp")).body).find((source) => source.sourceId === SOURCE)!.name).toBe(
            "旧备注",
        );

        patchMeta(f, (meta) => {
            meta.settings = sealSettings({
                sourceLabels: { ente: { name: "家里" } },
            });
        });
        expect(sourcesOf((await f.admin("/mcp")).body).find((source) => source.sourceId === SOURCE)!.name).toBe(
            "家里",
        );

        patchMeta(f, (meta) => {
            const providers = meta.providers as { displayName: string; note?: string }[];
            providers[0]!.note = "柜台";
            delete meta.settings;
        });
        expect(sourcesOf((await f.admin("/mcp")).body).find((source) => source.sourceId === SOURCE)!.name).toBe(
            "柜台",
        );

        patchMeta(f, (meta) => {
            const providers = meta.providers as { note?: string }[];
            delete providers[0]!.note;
        });
        const unnamed = await f.admin("/mcp");
        expect(unnamed.status).toBe(200);
        const unnamedBody = JSON.stringify(unnamed.body);
        expect(unnamedBody).not.toContain(email);
        expect(sourcesOf(unnamed.body).find((source) => source.sourceId === SOURCE)!.name).toBe(
            "Ente Auth",
        );

        patchMeta(f, (meta) => {
            meta.displayName = email;
            meta.settings = { ciphertext: "aaaa", nonce: "aaaa", revision: 1 };
        });
        const damaged = await f.admin("/mcp");
        expect(damaged.status).toBe(200);
        expect(JSON.stringify(damaged.body)).not.toContain(email);
        expect(sourcesOf(damaged.body).find((source) => source.sourceId === "kv")!.name).toBe("Vault");
        expect(sourcesOf(damaged.body).find((source) => source.sourceId === SOURCE)!.name).toBe(
            "Ente Auth",
        );
    });
});

const sealSettings = (value: unknown) => {
    const nonce = crypto.getRandomValues(new Uint8Array(24));
    const plaintext = new TextEncoder().encode(JSON.stringify(value));
    const { ciphertext, tag } = sealXChaCha20Poly1305(
        MASTER_KEY,
        nonce,
        plaintext,
        new TextEncoder().encode(
            JSON.stringify(["auth-workers:ui-settings", VAULT_ID, 1]),
        ),
    );
    plaintext.fill(0);
    return {
        ciphertext: base64(new Uint8Array([...ciphertext, ...tag])),
        nonce: base64(nonce),
        revision: 1,
    };
};

const patchMeta = (f: Fixture, patch: (meta: Record<string, unknown>) => void) => {
    const meta = JSON.parse(f.store.get("vault:meta")!) as Record<string, unknown>;
    patch(meta);
    f.store.set("vault:meta", JSON.stringify(meta));
};

const sourcesOf = (body: unknown) =>
    (body as { data: { sources: { sourceId: string; name: string }[] } }).data.sources;

describe("adminSourceName", () => {
    const email = "bound.account@example.com";
    const ente = {
        sourceId: SOURCE,
        type: "ente" as const,
        registryName: email,
    };

    it("uses the custom name, then the note, and skips emails", () => {
        expect(
            adminSourceName(
                { ...ente, providerNote: "柜台" },
                new Map([[SOURCE, { name: "个人", note: "旧备注" }]]),
            ),
        ).toBe("个人");
        expect(
            adminSourceName(ente, new Map([[SOURCE, { note: "旧备注" }]])),
        ).toBe("旧备注");
        expect(
            adminSourceName(ente, new Map([["ente", { name: "家里" }]])),
        ).toBe("家里");
        expect(
            adminSourceName({ ...ente, providerNote: "柜台" }, new Map()),
        ).toBe("柜台");
        expect(adminSourceName({ ...ente, providerNote: email }, new Map())).toBe(
            "Ente Auth",
        );
        expect(
            adminSourceName(
                {
                    sourceId: "kv",
                    type: "kv",
                    registryName: email,
                    providerNote: email,
                },
                new Map(),
            ),
        ).toBe("Vault");
        expect(
            adminSourceName(
                { sourceId: "kv", type: "kv", registryName: "保险库" },
                new Map(),
            ),
        ).toBe("保险库");
    });
});

/**
 * `/mcp` is the protocol endpoint and nothing else: the settings screen is
 * `/mcp-settings`, an ordinary page of the export. The deployment still gives
 * `/mcp` to the Worker (`run_worker_first`), so these cases pin down that the
 * Worker never diverts the path to the asset binding — whatever the request's
 * `Accept` says — because the production failure behind this design change was
 * `GET /mcp` with `Accept: text/html` reaching `assets.fetch` and returning a
 * `500` instead of the `405` the protocol's own method rule answers.
 */
describe("/mcp is the protocol endpoint, never a page", () => {
    beforeEach(async () => {
        f = await fixture();
    });
    let f: Fixture;

    /** A stand-in for the export: anything it is asked for, it records. */
    const exportAssets = () => {
        const fetched: string[] = [];
        const assets = {
            fetch: async (request: Request): Promise<Response> => {
                fetched.push(new URL(request.url).pathname);
                return new Response("<!doctype html><title>static</title>", {
                    headers: { "Content-Type": "text/html; charset=utf-8" },
                });
            },
        };
        return { assets, fetched };
    };

    it("answers GET with an HTML Accept with 405, and never touches the assets", async () => {
        const { assets, fetched } = exportAssets();
        const response = await f.worker.fetch(
            new Request(`${ORIGIN}/mcp`, {
                headers: {
                    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                },
            }),
            { ...f.env, ASSETS: assets },
            {} as ExecutionContext,
        );

        expect(response.status).toBe(405);
        expect(response.headers.get("Allow")).toBe("POST");
        // The reply is the MCP surface's own, not this Worker's envelope.
        expect(response.headers.get("Content-Type")).toContain("application/json");
        expect(await response.text()).toContain("METHOD_NOT_ALLOWED");
        expect(fetched).toEqual([]);
    });

    it("answers GET with a JSON Accept with 405 too", async () => {
        const { assets, fetched } = exportAssets();
        const response = await f.worker.fetch(
            new Request(`${ORIGIN}/mcp`, {
                headers: { Accept: "application/json, text/event-stream" },
            }),
            { ...f.env, ASSETS: assets },
            {} as ExecutionContext,
        );

        expect(response.status).toBe(405);
        expect(response.headers.get("Allow")).toBe("POST");
        expect(fetched).toEqual([]);
    });

    it("answers a wildcard-only or absent Accept the same way", async () => {
        const { assets, fetched } = exportAssets();
        for (const headers of [
            { Accept: "*/*" },
            {} as Record<string, string>,
        ]) {
            const response = await f.worker.fetch(
                new Request(`${ORIGIN}/mcp`, { headers }),
                { ...f.env, ASSETS: assets },
                {} as ExecutionContext,
            );
            expect(response.status).toBe(405);
        }
        expect(fetched).toEqual([]);
    });

    it("answers POST initialize with 403 when MCP is off, even with a browser Accept", async () => {
        const { assets, fetched } = exportAssets();
        const response = await f.worker.fetch(
            new Request(`${ORIGIN}/mcp`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
                },
                body: JSON.stringify(
                    rpc("initialize", {
                        protocolVersion: MCP_PROTOCOL_VERSION,
                        capabilities: {},
                        clientInfo: { name: "synthetic", version: "1" },
                    }),
                ),
            }),
            { ...f.env, ASSETS: assets },
            {} as ExecutionContext,
        );

        expect(response.status).toBe(403);
        expect(await response.text()).toContain("MCP_DISABLED");
        expect(response.headers.get("Content-Type")).toContain("application/json");
        expect(fetched).toEqual([]);
    });

    it("keeps DELETE on the protocol side", async () => {
        const { assets, fetched } = exportAssets();
        const response = await f.worker.fetch(
            new Request(`${ORIGIN}/mcp`, {
                method: "DELETE",
                headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
            }),
            { ...f.env, ASSETS: assets },
            {} as ExecutionContext,
        );

        expect(response.status).toBe(405);
        expect(fetched).toEqual([]);
    });
});
