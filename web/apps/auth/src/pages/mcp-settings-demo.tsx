import type {
    MCPAdminData,
    MCPAuditEvent,
    MCPCredential,
} from "@/components/auth-workers/api";
import McpPage from "@/components/auth-workers/McpPage";
import { startSession } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Screenshot harness for the MCP settings screen.
 *
 * The real `McpPage` against a synthetic `/api/v1/mcp`: switch on, two data
 * sources (one of them a mirror whose registry name is an email), one used
 * credential granted both sources and one unused credential granted by tag,
 * a mixed access log, and a create endpoint that answers with a placeholder
 * token so the one-time panel can be captured. Nothing here is real — no
 * deployment, no account, no code — and every request stays on the page.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1`, like the other harnesses.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const LOCAL = "kv";
const MIRROR = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e02";
// Relative to the capture, so the expiry chip reads as a live credential.
const t0 = Date.now();
/** 2026-12-23 20:42 SGT. The card prints this, not the created-at stamp. */
const usedAt = Date.parse("2026-12-23T12:42:00.000Z");

const credentials: MCPCredential[] = [
    {
        id: "cred-editor",
        name: "OpenMos",
        createdAt: t0 - 6 * 86_400_000,
        lastUsedAt: usedAt,
        grants: [
            { sourceId: LOCAL, mode: "all" },
            { sourceId: MIRROR, mode: "all" },
        ],
    },
    {
        id: "cred-mirror",
        name: "Mirror reader",
        createdAt: t0 - 2 * 86_400_000,
        grants: [
            {
                sourceId: LOCAL,
                mode: "tags",
                tags: ["work"],
                includeUntagged: false,
            },
        ],
    },
];

const audit: MCPAuditEvent[] = [
    {
        at: t0 - 2 * 60_000,
        credentialId: "cred-editor",
        credentialName: "OpenMos",
        tool: "get_code",
        result: "ok",
        issuer: "Example Mail",
        account: "mail@example.com",
        sourceId: LOCAL,
    },
    {
        at: t0 - 9 * 60_000,
        credentialId: "cred-mirror",
        credentialName: "Mirror reader",
        tool: "list_entries",
        result: "ok",
        reason: "entries:6",
    },
    {
        at: t0 - 26 * 60_000,
        credentialId: "cred-editor",
        credentialName: "OpenMos",
        tool: "get_code",
        result: "denied",
        reason: "not_found",
    },
    {
        at: t0 - 40 * 60_000,
        credentialId: "cred-mirror",
        credentialName: "Mirror reader",
        tool: "list_sources",
        result: "ok",
    },
    {
        at: t0 - 90 * 60_000,
        credentialId: "admin",
        credentialName: "",
        tool: "mcp.credential.create",
        result: "ok",
    },
    {
        at: t0 - 3 * 3_600_000,
        credentialId: "anonymous",
        credentialName: "",
        tool: "request",
        result: "denied",
        reason: "credential",
    },
];

const adminData = (): MCPAdminData => ({
    enabled: true,
    credentials: credentials.map((credential) => ({ ...credential })),
    sources: [
        {
            sourceId: LOCAL,
            name: "Vault",
            type: "kv",
            mode: "mirror",
            entryCount: 7,
            readable: true,
            tags: ["games", "money", "shared", "work"],
        },
        {
            sourceId: MIRROR,
            // The binding stores the account address here. The card must not.
            name: "freyue@outlook.com",
            type: "ente",
            mode: "mirror",
            entryCount: 5,
            readable: true,
            tags: ["money", "work"],
        },
        {
            sourceId: "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e03",
            name: "ops.user@example.com",
            type: "ente",
            mode: "display",
            entryCount: 0,
            readable: false,
            tags: [],
        },
    ],
    audit,
    limits: { maxNameLength: 80, maxExpiryDays: 3650, auditRetentionDays: 90 },
});

declare global {
    interface Window {
        /** Set by the harness so a capture can prove the token panel is real. */
        __mcpTokenIssued?: string;
    }
}

const install = () => {
    const original = globalThis.fetch.bind(globalThis);
    const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify({ success: true, data }), {
            status,
            headers: { "Content-Type": "application/json" },
        });

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input == "string"
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url;
        const path = new URL(url, "http://local.invalid").pathname;
        const method = (init?.method ?? "GET").toUpperCase();

        if (path === "/api/v1/mcp" && method === "GET")
            return json(adminData());
        if (path === "/api/v1/mcp" && method === "PUT")
            return json({ enabled: true });

        if (path === "/api/v1/mcp/credentials" && method === "POST") {
            const body = JSON.parse(String(init?.body ?? "{}")) as {
                name: string;
                grants: MCPCredential["grants"];
                expiresInDays?: number;
            };
            // A placeholder shaped like the real thing, and marked as one.
            const token = "onme_mcp_" + "Synthetic".padEnd(43, "x");
            window.__mcpTokenIssued = token;
            return json(
                {
                    credential: {
                        id: "cred-new",
                        name: body.name,
                        createdAt: t0,
                        grants: body.grants,
                        ...(body.expiresInDays !== undefined && {
                            expiresAt: t0 + body.expiresInDays * 86_400_000,
                        }),
                    },
                    token,
                },
                201,
            );
        }

        if (
            /^\/api\/v1\/mcp\/credentials\/[^/]+$/.test(path) &&
            method === "PUT"
        ) {
            const id = path.split("/").pop()!;
            return json({
                credential:
                    credentials.find((credential) => credential.id === id) ??
                    credentials[0],
            });
        }
        if (
            /^\/api\/v1\/mcp\/credentials\/[^/]+$/.test(path) &&
            method === "DELETE"
        )
            return json({ removed: path.split("/").pop() });

        if (path === "/api/v1/auth/session")
            return json({ username: "demo-admin" });

        return await original(input, init);
    };
};

const DemoMcpPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            install();
            startSession();
            const requestedLocale = new URLSearchParams(location.search).get(
                "locale",
            );
            const locale =
                requestedLocale === "en-US" || requestedLocale === "zh-TW"
                    ? requestedLocale
                    : "zh-CN";
            const i18n = (await import("i18next")).default;
            if (locale && i18n.resolvedLanguage != locale)
                await i18n.changeLanguage(locale);
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;
    if (!ready) return null;

    return <McpPage />;
};

export default DemoMcpPage;
