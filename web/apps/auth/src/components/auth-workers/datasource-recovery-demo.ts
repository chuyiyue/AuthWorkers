/**
 * Synthetic Worker + KV for the data source recovery screenshots and fixtures.
 *
 * Everything here is local to the page: a `Map` of KV strings persisted in
 * `sessionStorage` so a browser reload keeps the same synthetic deployment. No
 * request leaves the browser for the vault, and Ente's API is answered with an
 * empty 404 so the synthesized binding settles without touching the network.
 *
 * Scenarios (`?scenario=`):
 * - `unbound` (default): the reported four-key KV state, key + meta + index +
 *   migration marker, nothing bound;
 * - `damaged`: the same state with the wrapped key lost, so the screen has to
 *   show the recovery entry;
 * - `bound`: the unbound state plus a provider, its partition index and an
 *   encrypted session.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1` through the demo page that imports it.
 */

import type { VaultEnvelope } from "@/services/auth-workers/vault/types";

const STORE_KEY = "auth-workers:datasource-recovery-demo:v1";

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const json = (data: unknown, status = 200) =>
    new Response(
        JSON.stringify(
            status >= 400
                ? { success: false, error: data }
                : { success: true, data },
        ),
        { status, headers: { "Content-Type": "application/json" } },
    );

const failure = (code: string, message: string, status: number) =>
    json({ code, message }, status);

type Kv = Record<string, string>;

const loadKv = (): Kv | undefined => {
    try {
        const raw = sessionStorage.getItem(STORE_KEY);
        if (!raw) return undefined;
        const parsed = JSON.parse(raw) as unknown;
        return typeof parsed === "object" &&
            parsed !== null &&
            !Array.isArray(parsed)
            ? (parsed as Kv)
            : undefined;
    } catch {
        return undefined;
    }
};

const saveKv = (kv: Kv) => {
    try {
        sessionStorage.setItem(STORE_KEY, JSON.stringify(kv));
    } catch {
        // Nothing to do: a browser without sessionStorage only loses reloads.
    }
};

const parseJson = <T>(kv: Kv, key: string): T | undefined => {
    const raw = kv[key];
    if (raw === undefined) return undefined;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return undefined;
    }
};

interface DemoMeta {
    envelope: VaultEnvelope;
    schemaVersion: number;
    createdAt: number;
    migrated?: { at: number; by: "session" };
    displayName?: string;
    note?: string;
    providers?: {
        id: string;
        type: "ente";
        displayName: string;
        mode: "display" | "mirror";
    }[];
    settings?: { ciphertext: string; nonce: string; revision: number };
}

interface DemoIndex {
    vaultRevision: number;
    entries: { id: string; revision: number; updatedAt: number }[];
}

const providerId = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e01";

async function seedUnbound(kv: Kv) {
    const { createVaultEnvelope, newVaultKey } =
        await import("@/services/auth-workers/vault/crypto");
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    const vaultId = envelope.vaultId;
    kv["vault:meta"] = JSON.stringify({
        envelope,
        schemaVersion: 1,
        createdAt: Date.now(),
        migrated: { at: Date.now(), by: "session" },
    } satisfies DemoMeta);
    kv["vault:index"] = JSON.stringify({
        vaultRevision: 0,
        entries: [],
    } satisfies DemoIndex);
    kv["vault:key:migrated:" + vaultId] = JSON.stringify({
        vaultId,
        migratedAt: Date.now(),
    });
    kv["vault:key"] = JSON.stringify({
        format: 1,
        vaultId,
        ciphertext: base64(new Uint8Array(48)),
        nonce: base64(new Uint8Array(12)),
        wrappedAt: Date.now(),
        demoKey: base64(key),
    });
    key.fill(0);
}

async function seedBound(kv: Kv) {
    await seedUnbound(kv);
    const meta = parseJson<DemoMeta>(kv, "vault:meta")!;
    meta.providers = [
        {
            id: providerId,
            type: "ente",
            displayName: "demo@example.com",
            mode: "display",
        },
    ];
    kv["vault:meta"] = JSON.stringify(meta);
    kv["vault:source:" + providerId + ":index"] = JSON.stringify({
        vaultRevision: 0,
        entries: [],
    });
    const record = parseJson<{ demoKey?: string; vaultId: string }>(
        kv,
        "vault:key",
    );
    if (record?.demoKey) {
        const { encryptEnteBinding } =
            await import("@/services/auth-workers/vault/ente-session-storage");
        const key = Uint8Array.from(atob(record.demoKey), (c) =>
            c.charCodeAt(0),
        );
        const box = await encryptEnteBinding(
            { token: "synthetic-token", masterKey: "A".repeat(43) + "=" },
            record.vaultId,
            providerId,
            key,
        );
        key.fill(0);
        kv["vault:source:" + providerId + ":session"] = JSON.stringify(box);
    }
}

/** Installs the synthetic Worker over `fetch` and returns the scenario name. */
export async function installDatasourceRecoveryDemo() {
    const params = new URLSearchParams(window.location.search);
    const scenario = params.get("scenario") ?? "unbound";
    let kv = params.get("fresh") === "1" ? undefined : loadKv();
    if (!kv) {
        kv = {};
        if (scenario === "bound") await seedBound(kv);
        else {
            await seedUnbound(kv);
            if (scenario === "damaged") {
                delete kv["vault:key"];
            }
        }
        saveKv(kv);
    }

    const original = globalThis.fetch.bind(globalThis);

    const status = () => {
        const meta = parseJson<DemoMeta>(kv!, "vault:meta");
        if (!meta)
            return json({
                initialized: false,
                entryCount: 0,
                vaultRevision: 0,
            });
        const index = parseJson<DemoIndex>(kv!, "vault:index");
        const keyPresent = kv!["vault:key"] !== undefined;
        const migrated = meta.migrated !== undefined || keyPresent;
        return json({
            initialized: true,
            displayName: meta.displayName,
            note: meta.note,
            entryCount: index?.entries.length ?? 0,
            vaultRevision: index?.vaultRevision ?? 0,
            migrated,
            ...((!index || !keyPresent) && { damaged: true }),
        });
    };

    const snapshot = (sourceId: string | null) => {
        const meta = parseJson<DemoMeta>(kv!, "vault:meta");
        if (!meta) return failure("VAULT_NOT_INITIALIZED", "none", 404);
        if (sourceId && sourceId !== "kv") {
            if (!meta.providers?.some((provider) => provider.id === sourceId))
                return failure(
                    "SOURCE_NOT_FOUND",
                    "Vault source not found",
                    404,
                );
            const index = parseJson<DemoIndex>(
                kv!,
                `vault:source:${sourceId}:index`,
            );
            if (!index)
                return failure(
                    "VAULT_SOURCE_DAMAGED",
                    "Vault source index is missing or damaged",
                    503,
                );
            return json({
                envelope: meta.envelope,
                index,
                vaultRevision: index.vaultRevision,
            });
        }
        const index = parseJson<DemoIndex>(kv!, "vault:index");
        if (!index)
            return failure(
                "VAULT_INDEX_MISSING",
                "Vault index is missing or damaged",
                503,
            );
        return json({
            providers: meta.providers,
            envelope: meta.envelope,
            displayName: meta.displayName,
            note: meta.note,
            index,
            vaultRevision: index.vaultRevision,
        });
    };

    const sessionPath = /\/api\/v1\/vault\/sources\/([^/]+)\/session$/;

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input === "string"
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url;
        if (url.startsWith("https://api.ente.com")) {
            return new Response(JSON.stringify({}), { status: 404 });
        }
        const parsed = new URL(url, "http://local.invalid");
        const path = parsed.pathname;
        const method = (init?.method ?? "GET").toUpperCase();
        const sourceId = parsed.searchParams.get("sourceId");
        const body =
            typeof init?.body === "string"
                ? (JSON.parse(init.body) as Record<string, unknown>)
                : undefined;

        if (path.endsWith("/api/v1/auth/session"))
            return json({ username: "demo-admin" });

        if (path.endsWith("/api/v1/vault/status") && method === "GET")
            return status();

        if (path.endsWith("/api/v1/vault/key")) {
            if (method === "GET") {
                const record = parseJson<{ vaultId: string; demoKey?: string }>(
                    kv!,
                    "vault:key",
                );
                if (!record || !record.demoKey)
                    return failure(
                        "VAULT_KEY_MISSING",
                        "This vault has not been migrated to account sign-in yet",
                        404,
                    );
                return json({ vaultId: record.vaultId, key: record.demoKey });
            }
            const vaultId = String(body?.vaultId ?? "");
            kv!["vault:key"] = JSON.stringify({
                format: 1,
                vaultId,
                ciphertext: base64(new Uint8Array(48)),
                nonce: base64(new Uint8Array(12)),
                wrappedAt: Date.now(),
                demoKey: String(body?.key ?? ""),
            });
            kv!["vault:key:migrated:" + vaultId] = JSON.stringify({
                vaultId,
                migratedAt: Date.now(),
            });
            kv!["vault:index"] = JSON.stringify({
                vaultRevision: 0,
                entries: [],
            } satisfies DemoIndex);
            kv!["vault:meta"] = JSON.stringify({
                envelope: body?.envelope as VaultEnvelope,
                schemaVersion: 1,
                createdAt: Date.now(),
                migrated: { at: Date.now(), by: "session" },
            } satisfies DemoMeta);
            saveKv(kv!);
            return json({ vaultId, migrated: true }, 201);
        }

        if (path.endsWith("/api/v1/vault/reset")) {
            if (method !== "POST" || body?.confirm !== true)
                return failure("INVALID_REQUEST", "confirm required", 400);
            const names = Object.keys(kv!).filter((key) =>
                key.startsWith("vault:"),
            );
            for (const name of names) delete kv![name];
            saveKv(kv!);
            return json({ removed: names.length });
        }

        if (path.endsWith("/api/v1/vault/settings")) {
            const meta = parseJson<DemoMeta>(kv!, "vault:meta");
            if (!meta) return failure("VAULT_NOT_INITIALIZED", "none", 404);
            if (method === "GET")
                return json({
                    box: meta.settings
                        ? {
                              ciphertext: meta.settings.ciphertext,
                              nonce: meta.settings.nonce,
                          }
                        : null,
                    revision: meta.settings?.revision ?? 0,
                });
            const baseRevision = Number(body?.baseRevision ?? 0);
            const revision = baseRevision + 1;
            meta.settings = {
                ciphertext: String(body?.ciphertext ?? ""),
                nonce: String(body?.nonce ?? ""),
                revision,
            };
            kv!["vault:meta"] = JSON.stringify(meta);
            saveKv(kv!);
            return json({ revision });
        }

        if (path.endsWith("/api/v1/vault/meta") && method === "PATCH") {
            const meta = parseJson<DemoMeta>(kv!, "vault:meta");
            if (!meta) return failure("VAULT_NOT_INITIALIZED", "none", 404);
            if (typeof body?.displayName === "string")
                meta.displayName = body.displayName;
            kv!["vault:meta"] = JSON.stringify(meta);
            saveKv(kv!);
            return json({ displayName: meta.displayName, note: meta.note });
        }

        if (path.endsWith("/api/v1/vault/sources") && method === "PATCH") {
            const meta = parseJson<DemoMeta>(kv!, "vault:meta");
            if (!meta) return failure("VAULT_NOT_INITIALIZED", "none", 404);
            const id = String(body?.id ?? "");
            const providers = meta.providers ?? [];
            const existing = providers.find((provider) => provider.id === id);
            const provider = {
                id,
                type: "ente" as const,
                displayName: String(body?.displayName ?? ""),
                mode:
                    (body?.mode as "display" | "mirror" | undefined) ??
                    existing?.mode ??
                    "mirror",
            };
            meta.providers = [
                ...providers.filter((entry) => entry.id !== id),
                provider,
            ];
            kv!["vault:meta"] = JSON.stringify(meta);
            if (!kv![`vault:source:${id}:index`])
                kv![`vault:source:${id}:index`] = JSON.stringify({
                    vaultRevision: 0,
                    entries: [],
                });
            saveKv(kv!);
            return json(provider);
        }

        const sessionMatch = sessionPath.exec(path);
        if (sessionMatch) {
            const id = sessionMatch[1]!;
            const meta = parseJson<DemoMeta>(kv!, "vault:meta");
            if (!meta) return failure("VAULT_NOT_INITIALIZED", "none", 404);
            if (!meta.providers?.some((provider) => provider.id === id))
                return failure(
                    "SOURCE_NOT_FOUND",
                    "Vault source not found",
                    404,
                );
            const key = `vault:source:${id}:session`;
            if (method === "GET") {
                const record = parseJson<
                    { enabled: false } | { ciphertext: string; nonce: string }
                >(kv!, key);
                return json(
                    record && "enabled" in record
                        ? { enabled: false, box: null }
                        : { enabled: true, box: record ?? null },
                );
            }
            if (method === "DELETE") {
                delete kv![key];
            } else if (typeof body?.enabled === "boolean") {
                kv![key] = JSON.stringify({ enabled: body.enabled });
            } else {
                kv![key] = JSON.stringify({
                    ciphertext: body?.ciphertext,
                    nonce: body?.nonce,
                });
            }
            saveKv(kv!);
            return json({});
        }

        if (path.endsWith("/api/v1/vault") && method === "GET")
            return snapshot(sourceId);

        if (path.endsWith("/api/v1/vault/entries/batch"))
            return json({ entries: [], missing: [] });

        if (path.endsWith("/api/v1/vault/entries") && method === "POST") {
            saveKv(kv!);
            return json(
                {
                    entry: { id: body?.id, revision: 1, updatedAt: Date.now() },
                    vaultRevision: 1,
                },
                201,
            );
        }

        return await original(input, init);
    };

    interface DemoWindow extends Window {
        __dsRecoveryDemo?: {
            keys: () => string[];
            bindSynthetic: () => Promise<string[]>;
        };
    }
    (window as DemoWindow).__dsRecoveryDemo = {
        keys: () => Object.keys(kv!).sort(),
        bindSynthetic: async () => {
            const { bindVerifiedEnteAccount } =
                await import("@/services/auth-workers/vault/bind-account");
            await bindVerifiedEnteAccount(
                42,
                "demo@example.com",
                "synthetic-token",
                "A".repeat(43) + "=",
            );
            saveKv(kv!);
            return Object.keys(kv!).sort();
        },
    };

    return scenario;
}
