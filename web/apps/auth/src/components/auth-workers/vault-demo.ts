/**
 * Screenshot harness for the vault screens.
 *
 * Nothing here is real. It answers the Worker's `/api/v1/vault*` and
 * `/api/v1/auth/session` routes from inside the page, using the app's own
 * crypto (`createVaultEnvelope`, `encryptEntry`) so the vault really unlocks and
 * the cards really generate codes — the alternative, a hand-written ciphertext
 * fixture, is what left round one with an empty screen. Every secret below is a
 * placeholder, and every source is invented.
 *
 * Shapes it produces, because the screenshots have to prove each of them:
 *
 * - one code present in the vault *and* in an Ente source, byte for byte, so the
 *   dedup shows one card with two source marks;
 * - one code that exists in both but with a different secret, so it must stay
 *   two cards;
 * - entries in each source alone, a pinned one, tags, an 8-digit one;
 * - two Ente sources with different storing modes (display-only and mirror).
 *
 * Imported only by `src/pages/vault-demo.tsx`, which renders nothing unless the
 * build set `NEXT_PUBLIC_VAULT_DEMO=1`.
 */
import { createVaultEnvelope, encryptEntry } from "@/services/auth-workers/vault/crypto";
import {
    LOCAL_SOURCE_ID,
    type CipherBox,
    type VaultEntry,
    type VaultEnvelope,
    type VaultOtp,
} from "@/services/auth-workers/vault/types";

const secret = "JBSWY3DPEHPK3PXP";
const sharedSecret = "MFRGGZDFMZTWQ2LK";
const t0 = 1_765_000_000_000;
const password = "synthetic screenshot password";

const sourceA = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e01";
const sourceB = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e02";

const otp = (patch: Partial<VaultOtp> & Pick<VaultOtp, "issuer" | "account">): VaultOtp => ({
    secret,
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
    ...patch,
});

const entry = (
    id: string,
    sourceId: string,
    fields: VaultOtp,
    patch: Partial<VaultEntry> = {},
): VaultEntry => ({
    ...fields,
    id,
    sourceId,
    createdAt: t0,
    updatedAt: t0,
    syncWithEnte: sourceId !== LOCAL_SOURCE_ID,
    syncState: sourceId === LOCAL_SOURCE_ID ? "local-only" : "synced",
    origin: sourceId === LOCAL_SOURCE_ID ? "kv" : "ente",
    ...(sourceId !== LOCAL_SOURCE_ID && {
        syncTargetSourceId: sourceId,
        syncTargetSourceIds: [sourceId],
    }),
    ...patch,
});

const shared = otp({
    issuer: "GitHub",
    account: "demo.user@example.com",
    secret: sharedSecret,
});

const entries: VaultEntry[] = [
    // The same code in the vault and in Ente source A: one card, two marks.
    entry("kv-shared", LOCAL_SOURCE_ID, shared, { pinned: true, tags: ["work"] }),
    entry(`${sourceA}-shared`, sourceA, shared, { tags: ["work"] }),
    // Same account, different secret: a genuinely different code, two cards.
    entry("kv-github-old", LOCAL_SOURCE_ID, otp({ issuer: "GitHub", account: "demo.user@example.com" }), {
        tags: ["work"],
    }),
    entry(`${sourceA}-mail`, sourceA, otp({ issuer: "Google", account: "demo.user@gmail.example" })),
    entry(`${sourceA}-cloudflare`, sourceA, otp({ issuer: "Cloudflare", account: "ops@example.com" })),
    // Four issuers the vendored catalogue really covers, next to each other on
    // one screen: if the matching failed they would all be the same letter
    // avatar, which is the thing round four had to fix.
    entry(`${sourceA}-notion`, sourceA, otp({ issuer: "Notion", account: "notes@example.com" })),
    entry(`${sourceA}-amazon`, sourceA, otp({ issuer: "Amazon", account: "shop@example.com" })),
    entry(`${sourceA}-gitlab`, sourceA, otp({ issuer: "GitLab", account: "dev@example.com" })),
    entry(`${sourceA}-dropbox`, sourceA, otp({ issuer: "Dropbox", account: "files@example.com" })),
    entry(`${sourceB}-bank`, sourceB, otp({ issuer: "Example Bank", account: "demo.user@example.com" }), {
        tags: ["finance"],
    }),
    entry(`${sourceB}-host`, sourceB, otp({ issuer: "Example Host", account: "ops@example.com" }), {
        tags: ["infra"],
    }),
    // No bundled artwork for this one, so it shows the letter avatar: the
    // fallback is visible in the same screenshot as the matches.
    entry(`${sourceB}-gym`, sourceB, otp({ issuer: "Example Gym", account: "member@example.com" })),
    entry(`${sourceB}-discord`, sourceB, otp({ issuer: "Discord", account: "demo-user" })),
    entry(
        "kv-cycle",
        LOCAL_SOURCE_ID,
        otp({ issuer: "Example Cycle", account: "cycling@example.com", digits: 8, period: 60 }),
    ),
    // One entry in the trash, so the trash screen has a row.
    entry("kv-trashed", LOCAL_SOURCE_ID, otp({ issuer: "Example Trashed", account: "old@example.com" }), {
        trashedAt: t0,
    }),
];

const sources = [
    {
        id: sourceA,
        type: "ente" as const,
        displayName: "Ente Auth",
        mode: "mirror" as const,
        syncStatus: "complete" as const,
        lastSyncedAt: t0 + 60 * 60 * 1000,
    },
    {
        id: sourceB,
        type: "ente" as const,
        displayName: "Ente Auth",
        mode: "display" as const,
        syncStatus: "idle" as const,
    },
];

/**
 * Preferences the harness account "already has". Real preferences live in the
 * vault, so the harness serves them the same way the Worker does: one sealed
 * box and a revision. `uiSettings` is set here rather than read from a URL by
 * the capture script, because there is no browser-side setting to write any
 * more.
 */
export const demoUiSettings = {
    locale: "zh-CN",
    sourceLabels: {
        ente: { name: "Ente Auth", note: "个人" },
    },
    // One of the two Ente sources was given the light project logo, so the list,
    // the filter and the per-entry source tags all have to show it.
    sourceIcons: {
        [sourceB]: "onme-light",
    },
};

const json = (data: unknown) =>
    new Response(JSON.stringify({ success: true, data }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
    });

/**
 * Build the encrypted envelopes the page will read. Done once, at install
 * time, with the same functions the app uses to write a real vault.
 */
async function buildVault() {
    const envelope: VaultEnvelope = await createVaultEnvelope(password);
    const { unwrapVaultKey } = await import("@/services/auth-workers/vault/crypto");
    const key = await unwrapVaultKey(password, envelope);

    const bySource = new Map<string, typeof entries>();
    for (const row of entries) {
        const list = bySource.get(row.sourceId) ?? [];
        list.push(row);
        bySource.set(row.sourceId, list);
    }

    const boxes = new Map<string, { box: CipherBox; revision: number }>();
    const indexes = new Map<string, { id: string; revision: number; updatedAt: number }[]>();
    for (const [sourceId, rows] of bySource) {
        const index = [];
        for (const row of rows) {
            const box = await encryptEntry(row, envelope.vaultId, 1, key);
            boxes.set(row.id, { box, revision: 1 });
            index.push({ id: row.id, revision: 1, updatedAt: row.updatedAt });
        }
        indexes.set(sourceId, index);
    }
    return { envelope, boxes, indexes };
}

type Built = Awaited<ReturnType<typeof buildVault>>;

const snapshot = (built: Built, sourceId?: string) => {
    const id = sourceId ?? LOCAL_SOURCE_ID;
    return {
        providers: sourceId ? undefined : sources,
        envelope: built.envelope,
        displayName: sourceId ? undefined : "Vault",
        index: { vaultRevision: 1, entries: built.indexes.get(id) ?? [] },
        vaultRevision: 1,
    };
};

/** Installs the harness over `fetch`; other paths fall through to the network. */
export const installVaultDemo = async () => {
    const built = await buildVault();
    const original = globalThis.fetch.bind(globalThis);

    // The settings record the screens read: encrypted with the same vault key,
    // exactly like the deployed Worker's `vault:meta.settings`.
    const { encryptSettings } = await import(
        "@/services/auth-workers/vault/ui-settings"
    );
    const settingsBox = await encryptSettings(
        { ...demoUiSettings, updatedAt: t0 },
        built.envelope.vaultId,
        await (await import("@/services/auth-workers/vault/crypto")).unwrapVaultKey(
            password,
            built.envelope,
        ),
    );
    let settingsRevision = 1;

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input == "string"
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url;
        const parsed = new URL(url, "http://local.invalid");
        const path = parsed.pathname;
        const method = (init?.method ?? "GET").toUpperCase();
        const sourceId = parsed.searchParams.get("sourceId") ?? undefined;

        if (path.endsWith("/api/v1/auth/session"))
            return json({ username: "demo-admin" });

        // The session probe every Ente source runs after unlock. Answering
        // "nothing saved" is honest here: there is no real Ente session, and a
        // 404 from the harness would show up as a console error.
        if (/\/api\/v1\/vault\/sources\/[^/]+\/session$/.test(path))
            return json({ enabled: false, box: null });

        if (path.endsWith("/api/v1/vault/status"))
            return json({
                initialized: true,
                displayName: "Vault",
                entryCount: entries.filter((row) => row.sourceId === LOCAL_SOURCE_ID).length,
                vaultRevision: 1,
            });

        if (path.endsWith("/api/v1/vault") && method === "GET")
            return json(snapshot(built, sourceId));

        if (path.endsWith("/api/v1/vault/entries/batch")) {
            const ids = JSON.parse(String(init?.body ?? "{}")).ids as string[];
            return json({
                entries: ids
                    .map((id) => {
                        const found = built.boxes.get(id);
                        return found && { id, ...found.box, revision: found.revision };
                    })
                    .filter(Boolean),
                missing: ids.filter((id) => !built.boxes.has(id)),
            });
        }

        if (path.endsWith("/api/v1/vault/settings")) {
            if (method !== "PUT") return json({ box: settingsBox, revision: settingsRevision });
            settingsRevision += 1;
            return json({ revision: settingsRevision });
        }

        if (path.endsWith("/api/v1/vault/meta") && method === "PATCH") {
            const body = JSON.parse(String(init?.body ?? "{}"));
            return json({ displayName: body.displayName ?? "Vault" });
        }

        if (path.endsWith("/api/v1/vault/sources") && method === "PATCH") {
            const body = JSON.parse(String(init?.body ?? "{}"));
            const existing = sources.find((source) => source.id === body.id);
            // Mirrors the Worker: `icon` is the legacy per-source field, and the
            // label the picker writes lives in the settings record instead.
            return json({
                id: body.id,
                type: "ente",
                displayName: body.displayName ?? existing?.displayName,
                icon: body.icon,
                mode: body.mode ?? existing?.mode ?? "mirror",
            });
        }

        return await original(input, init);
    };
};

export const demoVaultPassword = password;
