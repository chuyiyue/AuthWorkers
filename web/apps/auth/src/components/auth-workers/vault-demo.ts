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
import {
    createVaultEnvelope,
    encryptEntry,
} from "@/services/auth-workers/vault/crypto";
import type { CardLayout } from "@/services/auth-workers/vault/ui-settings";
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
/**
 * The master key the harness files under the stub session. Nothing here is a
 * credential: the stub answers `GET /vault/key` with this key, which is exactly
 * what the real Worker does for a signed-in tab.
 */
const masterKey = crypto.getRandomValues(new Uint8Array(32));

const sourceA = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e01";
const sourceB = "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e02";

const otp = (
    patch: Partial<VaultOtp> & Pick<VaultOtp, "issuer" | "account">,
): VaultOtp => ({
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
    entry("kv-shared", LOCAL_SOURCE_ID, shared, {
        pinned: true,
        tags: ["work"],
    }),
    entry(`${sourceA}-shared`, sourceA, shared, { tags: ["work"] }),
    // Same account, different secret: a genuinely different code, two cards.
    entry(
        "kv-github-old",
        LOCAL_SOURCE_ID,
        otp({ issuer: "GitHub", account: "demo.user@example.com" }),
        {
            tags: ["work"],
        },
    ),
    entry(
        `${sourceA}-mail`,
        sourceA,
        otp({ issuer: "Google", account: "demo.user@gmail.example" }),
    ),
    entry(
        `${sourceA}-cloudflare`,
        sourceA,
        otp({ issuer: "Cloudflare", account: "ops@example.com" }),
    ),
    // Four issuers the vendored catalogue really covers, next to each other on
    // one screen: if the matching failed they would all be the same letter
    // avatar, which is the thing round four had to fix.
    entry(
        `${sourceA}-notion`,
        sourceA,
        otp({ issuer: "Notion", account: "notes@example.com" }),
    ),
    entry(
        `${sourceA}-amazon`,
        sourceA,
        otp({ issuer: "Amazon", account: "shop@example.com" }),
    ),
    entry(
        `${sourceA}-gitlab`,
        sourceA,
        otp({ issuer: "GitLab", account: "dev@example.com" }),
    ),
    entry(
        `${sourceA}-binance`,
        sourceA,
        otp({ issuer: "Binance.com", account: "trader@example.com" }),
    ),
    entry(
        `${sourceA}-dropbox`,
        sourceA,
        otp({ issuer: "Dropbox", account: "files@example.com" }),
    ),
    entry(
        `${sourceB}-bank`,
        sourceB,
        otp({ issuer: "Example Bank", account: "demo.user@example.com" }),
        {
            tags: ["finance"],
            displayOnly: true,
        },
    ),
    entry(
        `${sourceB}-host`,
        sourceB,
        otp({ issuer: "Example Host", account: "ops@example.com" }),
        {
            tags: ["infra"],
            displayOnly: true,
        },
    ),
    // The two tag shapes a card has to survive: more tags than the title row
    // lists (so the row counts the rest), and one tag long enough to need the
    // room the issuer name gives back.
    entry(
        `${sourceB}-many`,
        sourceB,
        otp({ issuer: "Example Many", account: "many@example.com" }),
        {
            tags: ["work", "finance", "infra", "personal"],
            displayOnly: true,
        },
    ),
    entry(
        `${sourceB}-long`,
        sourceB,
        otp({ issuer: "Example Long", account: "long@example.com" }),
        {
            tags: ["self-hosted-infrastructure-maintenance"],
            displayOnly: true,
        },
    ),
    // No bundled artwork for this one, so it exercises the remote fallback
    // through this deployment's lookup endpoint (stubbed in installVaultDemo).
    entry(
        `${sourceB}-gym`,
        sourceB,
        otp({ issuer: "Example Gym", account: "member@example.com" }),
        {
            displayOnly: true,
        },
    ),
    entry(
        `${sourceB}-discord`,
        sourceB,
        otp({ issuer: "Discord", account: "demo-user" }),
        {
            displayOnly: true,
        },
    ),
    entry(
        "kv-cycle",
        LOCAL_SOURCE_ID,
        otp({
            issuer: "Example Cycle",
            account: "cycling@example.com",
            digits: 8,
            period: 60,
        }),
    ),
    // One entry in the trash, so the trash screen has a row.
    entry(
        "kv-trashed",
        LOCAL_SOURCE_ID,
        otp({ issuer: "Example Trashed", account: "old@example.com" }),
        {
            trashedAt: t0,
        },
    ),
    // Counter-based and Steam codes have no next code at all, so the card must
    // draw nothing where a TOTP card draws its next code. Both are here so that
    // "no placeholder" is a thing a capture can check.
    entry("kv-hotp", LOCAL_SOURCE_ID, {
        ...otp({ issuer: "Example HOTP", account: "hotp@example.com" }),
        type: "hotp",
        counter: 3,
    }),
    entry("kv-steam", LOCAL_SOURCE_ID, {
        ...otp({ issuer: "Example Steam", account: "steam@example.com" }),
        type: "steam",
        digits: 5,
    }),
];

const sources = [
    {
        id: sourceA,
        type: "ente" as const,
        // The binding writes the account's email here; the list draws it under
        // the source's name. Synthetic, like everything else in this file.
        displayName: "demo.user@example.com",
        mode: "mirror" as const,
        syncStatus: "complete" as const,
        lastSyncedAt: t0 + 60 * 60 * 1000,
    },
    {
        id: sourceB,
        type: "ente" as const,
        displayName: "ops.user@example.com",
        mode: "display" as const,
        syncStatus: "idle" as const,
    },
];

/**
 * The synthetic Ente bindings, and the pulls they answer.
 *
 * A capture has to show the two halves of the manual-only change: a page that
 * opens and pulls nothing, then a button that pulls. So the harness keeps one
 * session per source, sealed with the real `encryptEnteBinding` under the
 * harness vault's key, and stands in for the Ente API's diff endpoint.
 *
 * `window.__entePullCount` is the number the screenshot script asserts on: zero
 * while the page is loading, more than zero after the button.
 */
const demoBindings = new Map<string, CipherBox>();
const demoSessionSaved = new Set<string>();
/** The token and master key are placeholders, like every other secret here. */
const demoEnteBinding = {
    token: "synthetic-ente-token",
    masterKey: "A".repeat(43) + "=",
};

declare global {
    interface Window {
        __entePullCount?: number;
        __entePullsStarted?: number;
    }
}

const countPull = () => {
    window.__entePullCount = (window.__entePullCount ?? 0) + 1;
    window.__entePullsStarted = (window.__entePullsStarted ?? 0) + 1;
};

/** The Ente side of a manual sync: one empty diff page, and a count of them. */
const answerEntePull = () => {
    countPull();
    return new Response(JSON.stringify({ diff: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
    });
};

/**
 * The account's authenticator key, sealed for the synthetic binding.
 *
 * A manual sync reads this first and decrypts it with the binding's master key;
 * the engine then pulls the diff with the key it gets back. Sealing it with the
 * real `encryptBox` under the harness's placeholder master key keeps that path
 * genuine — nothing here can be accepted unless the crypto actually works.
 */
let demoKeyBox: Promise<Awaited<ReturnType<typeof sealDemoKeyBox>>> | undefined;

const sealDemoKeyBox = async () => {
    const { encryptBox } = await import("ente-prelogin-wasm");
    const authenticatorKey = crypto.getRandomValues(new Uint8Array(32));
    const box = await encryptBox(
        btoa(String.fromCharCode(...authenticatorKey)),
        demoEnteBinding.masterKey,
    );
    return box as { encryptedData: string; nonce: string };
};

const encryptDemoAuthenticatorKey = () => (demoKeyBox ??= sealDemoKeyBox());

const remoteGymIcon =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0ea5e9"/><circle cx="18" cy="32" r="7" fill="#fff"/><circle cx="46" cy="32" r="7" fill="#fff"/><rect x="18" y="29" width="28" height="6" fill="#fff"/></svg>';

/**
 * Preferences the harness account "already has". Real preferences live in the
 * vault, so the harness serves them the same way the Worker does: one sealed
 * box and a revision. `uiSettings` is set here rather than read from a URL by
 * the capture script, because there is no browser-side setting to write any
 * more. `cardLayout` is the one part a capture chooses, because each of the two
 * layouts is shot separately.
 */
export const demoUiSettings = (cardLayout: CardLayout = "grid") => ({
    locale: "zh-CN",
    cardLayout,
    sourceLabels: {
        ente: { name: "Ente Auth", note: "个人" },
    },
    // One of the two Ente sources was given the light project logo, so the list,
    // the filter and the per-entry source tags all have to show it.
    sourceIcons: {
        [sourceB]: "onme-light",
    },
});

const json = (data: unknown, status = 200) =>
    new Response(
        JSON.stringify(
            status >= 400
                ? { success: false, error: data }
                : { success: true, data },
        ),
        { status, headers: { "Content-Type": "application/json" } },
    );

/**
 * Build the encrypted envelopes the page will read. Done once, at install
 * time, with the same functions the app uses to write a real vault.
 */
async function buildVault(demoEntries = entries) {
    // The real creation path: the envelope seals the key under a random wrap
    // nobody opens, and the key itself travels through `/vault/key`.
    const envelope: VaultEnvelope = await createVaultEnvelope(masterKey);
    const key = masterKey;

    const bySource = new Map<string, typeof entries>();
    for (const row of demoEntries) {
        const list = bySource.get(row.sourceId) ?? [];
        list.push(row);
        bySource.set(row.sourceId, list);
    }

    const boxes = new Map<string, { box: CipherBox; revision: number }>();
    const indexes = new Map<
        string,
        { id: string; revision: number; updatedAt: number }[]
    >();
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

/** Installs the harness over `fetch`; other paths fall through to the network.
 *
 * `cardLayout` seeds the account's settings record with one of the two
 * layouts, so a capture opens the list already in the layout it is shooting.
 */
export const installVaultDemo = async (
    cardLayout: CardLayout = "grid",
    empty = false,
) => {
    const demoEntries = empty ? [] : entries;
    const built = await buildVault(demoEntries);
    const original = globalThis.fetch.bind(globalThis);

    // The bindings the harness sources are "already bound with". Sealed by the
    // real function, under the real vault id and key, so the screens decrypt
    // them exactly as they would a Worker record.
    const { encryptEnteBinding } = await import(
        "@/services/auth-workers/vault/ente-session-storage"
    );
    demoBindings.clear();
    demoSessionSaved.clear();
    for (const source of sources) {
        demoBindings.set(
            source.id,
            await encryptEnteBinding(
                demoEnteBinding,
                built.envelope.vaultId,
                source.id,
                masterKey,
            ),
        );
        demoSessionSaved.add(source.id);
    }
    window.__entePullCount = 0;
    window.__entePullsStarted = 0;

    // The settings record the screens read: encrypted with the same vault key,
    // exactly like the deployed Worker's `vault:meta.settings`.
    const { encryptSettings } =
        await import("@/services/auth-workers/vault/ui-settings");
    const { encryptSyncHistory } =
        await import("@/services/auth-workers/sync/history");
    let settingsBox = await encryptSettings(
        { ...demoUiSettings(cardLayout), updatedAt: t0 },
        built.envelope.vaultId,
        masterKey,
    );
    let settingsRevision = 1;
    let syncHistoryBox = await encryptSyncHistory(
        [
            {
                id: "demo-sync-1",
                at: t0 + 95 * 60 * 1000,
                sourceId: sourceA,
                sourceName: "demo.user@example.com",
                sourceType: "ente",
                trigger: "manual",
                ok: true,
                counts: {
                    pulled: 12,
                    added: 1,
                    updated: 2,
                    removed: 0,
                    failed: 0,
                },
            },
            {
                id: "demo-sync-2",
                at: t0 + 72 * 60 * 1000,
                sourceId: sourceB,
                sourceName:
                    "ops-very-long-account-name.example@subdomain.example.com",
                sourceType: "ente",
                // A page-open run is what the manual-only change stopped
                // producing; the harness shows only runs a user asked for.
                trigger: "manual",
                ok: false,
                counts: {
                    pulled: 0,
                    added: 0,
                    updated: 0,
                    removed: 0,
                    failed: 0,
                },
                failure: { kind: "http", status: 401 },
            },
            {
                id: "demo-sync-3",
                at: t0 + 30 * 60 * 1000,
                sourceId: sourceA,
                sourceName: "demo.user@example.com",
                sourceType: "ente",
                trigger: "bind",
                ok: true,
                counts: {
                    pulled: 11,
                    added: 11,
                    updated: 0,
                    removed: 0,
                    failed: 0,
                },
            },
            {
                id: "demo-sync-4",
                at: t0 + 10 * 60 * 1000,
                sourceId: sourceB,
                sourceName: "ops.user@example.com",
                sourceType: "ente",
                trigger: "manual",
                ok: false,
                counts: {
                    pulled: 0,
                    added: 0,
                    updated: 0,
                    removed: 0,
                    failed: 0,
                },
                failure: { kind: "network" },
            },
        ],
        built.envelope.vaultId,
        masterKey,
    );
    let syncHistoryRevision = 1;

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

        // The one request a manual sync makes to Ente. It is counted, so the
        // capture script can assert that loading the page made none of them.
        if (parsed.hostname === "api.ente.com" && path === "/authenticator/entity/diff")
            return answerEntePull();

        // A real manual sync asks for the account's authenticator key first, and
        // the key is a box the app decrypts with the binding's master key. It is
        // sealed here with the real `encryptBox`, so the engine runs its real
        // decrypt and the capture never invents an answer it would not accept.
        if (parsed.hostname === "api.ente.com" && path === "/authenticator/key") {
            const box = await encryptDemoAuthenticatorKey();
            return new Response(
                JSON.stringify({
                    encryptedKey: box.encryptedData,
                    header: box.nonce,
                }),
                { status: 200, headers: { "Content-Type": "application/json" } },
            );
        }

        if (path.endsWith("/api/v1/auth/session"))
            return json({ username: "demo-admin" });

        // The unlock: the key, for the stub session. Same shape as the Worker.
        if (path.endsWith("/api/v1/vault/key") && method === "GET")
            return json({
                vaultId: built.envelope.vaultId,
                key: btoa(String.fromCharCode(...masterKey)),
            });

        // The session probe every Ente source runs after unlock. The harness
        // answers with the synthetic binding written below, so a capture shows a
        // source that can actually be synced — and, since opening no longer
        // syncs, shows it waiting for the button.
        if (/\/api\/v1\/vault\/sources\/[^/]+\/session$/.test(path)) {
            const id = /\/([^/]+)\/session$/.exec(path)?.[1] ?? "";
            if (method === "PUT") {
                // The binding's ciphertext is opaque to the harness; recording
                // that it arrived is all the screen needs.
                demoSessionSaved.add(id);
                return json({});
            }
            if (method === "DELETE") {
                demoSessionSaved.delete(id);
                return json({});
            }
            const box = demoBindings.get(id);
            return json(
                box && demoSessionSaved.has(id)
                    ? { enabled: true, box }
                    : { enabled: false, box: null },
            );
        }

        if (path.endsWith("/api/v1/vault/status"))
            return json({
                initialized: true,
                displayName: "Vault",
                entryCount: demoEntries.filter(
                    (row) => row.sourceId === LOCAL_SOURCE_ID,
                ).length,
                vaultRevision: 1,
                migrated: true,
            });

        if (path.endsWith("/api/v1/vault") && method === "GET")
            return json(snapshot(built, sourceId));

        // One synthetic remote mark through this deployment's lookup path, so
        // the screenshot can show local domain matching and the remote fallback
        // in the same list. Any other issuer is a harmless miss.
        if (path.endsWith("/api/v1/icons") && method === "GET") {
            const issuer = parsed.searchParams.get("issuer") ?? "";
            if (issuer === "Example Gym")
                return new Response(remoteGymIcon, {
                    status: 200,
                    headers: { "Content-Type": "image/svg+xml" },
                });
            return new Response(JSON.stringify({}), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            });
        }

        if (path.endsWith("/api/v1/vault/entries/batch")) {
            const ids = JSON.parse(String(init?.body ?? "{}")).ids as string[];
            return json({
                entries: ids
                    .map((id) => {
                        const found = built.boxes.get(id);
                        return (
                            found && {
                                id,
                                ...found.box,
                                revision: found.revision,
                            }
                        );
                    })
                    .filter(Boolean),
                missing: ids.filter((id) => !built.boxes.has(id)),
            });
        }

        // A sync writes the rows it pulled and bumped. The harness accepts the
        // write and remembers it, so a manual run finishes here instead of
        // reaching for a server that is not running.
        const writeEntry = /\/api\/v1\/vault\/entries\/([^/]+)$/.exec(path);
        if (writeEntry && (method === "PUT" || method === "POST")) {
            const body = JSON.parse(String(init?.body ?? "{}")) as {
                ciphertext?: string;
                nonce?: string;
            };
            if (writeEntry[1] !== "batch" && body.ciphertext && body.nonce) {
                built.boxes.set(writeEntry[1]!, {
                    box: { ciphertext: body.ciphertext, nonce: body.nonce },
                    revision: 2,
                });
            }
            return json({ entry: { id: writeEntry[1], revision: 2 } });
        }

        if (path.endsWith("/api/v1/vault/entries") && method === "POST") {
            const body = JSON.parse(String(init?.body ?? "{}")) as {
                id?: string;
                ciphertext?: string;
                nonce?: string;
            };
            if (body.id && body.ciphertext && body.nonce) {
                built.boxes.set(body.id, {
                    box: { ciphertext: body.ciphertext, nonce: body.nonce },
                    revision: 1,
                });
            }
            return json({ entry: { id: body.id, revision: 1 } });
        }

        if (path.endsWith("/api/v1/vault/settings")) {
            if (method !== "PUT")
                return json({ box: settingsBox, revision: settingsRevision });
            const { baseRevision, ...box } = JSON.parse(String(init?.body)) as
                CipherBox & { baseRevision: number };
            if (baseRevision !== settingsRevision)
                return json({ code: "SETTINGS_CONFLICT" }, 409);
            settingsBox = box;
            settingsRevision += 1;
            return json({ revision: settingsRevision });
        }

        if (path.endsWith("/api/v1/vault/sync-history")) {
            if (method !== "PUT")
                return json({
                    box: syncHistoryBox,
                    revision: syncHistoryRevision,
                });
            const body = JSON.parse(String(init?.body ?? "{}")) as CipherBox & {
                baseRevision: number;
            };
            if (body.baseRevision !== syncHistoryRevision)
                return json(
                    {
                        code: "SYNC_HISTORY_CONFLICT",
                        message: "Sync history has changed elsewhere",
                        revision: syncHistoryRevision,
                    },
                    409,
                );
            syncHistoryBox = { ciphertext: body.ciphertext, nonce: body.nonce };
            syncHistoryRevision += 1;
            return json({ revision: syncHistoryRevision });
        }

        if (path.endsWith("/api/v1/vault/meta") && method === "PATCH") {
            const body = JSON.parse(String(init?.body ?? "{}"));
            return json({ displayName: body.displayName ?? "Vault" });
        }

        if (path.endsWith("/api/v1/vault/sources") && method === "PATCH") {
            const body = JSON.parse(String(init?.body ?? "{}")) as {
                id: string;
                displayName?: string;
                icon?: string;
                mode?: "display" | "mirror";
            };
            const existing = sources.find((source) => source.id === body.id);
            const saved = {
                id: body.id,
                type: "ente" as const,
                displayName: body.displayName ?? existing?.displayName ?? "",
                icon: body.icon,
                mode: body.mode ?? existing?.mode ?? ("mirror" as const),
                syncStatus: existing?.syncStatus ?? ("idle" as const),
                ...(existing?.lastSyncedAt !== undefined && {
                    lastSyncedAt: existing.lastSyncedAt,
                }),
            };
            if (existing) Object.assign(existing, saved);
            else sources.push(saved as (typeof sources)[number]);
            // Mirrors the Worker: `icon` is the legacy per-source field, and the
            // label the picker writes lives in the settings record instead.
            return json(saved);
        }

        return await original(input, init);
    };
};

/**
 * A vault created before the vault password was removed, for the migration
 * screenshot: the key sealed under an old password, no key record, and no
 * `migrated` flag. The page runs the real `migrate` path against it, so the
 * capture shows what that path actually renders rather than a mock card.
 *
 * Everything the migration writes is answered here as the Worker would answer
 * it: the new key record, the replacement envelope and the marker. Nothing
 * leaves the page.
 */
export const installLegacyVaultDemo = async () => {
    const { sealXChaCha, deriveArgon2idKey } =
        await import("ente-base/crypto/xchacha");
    const legacyPassword = "synthetic legacy vault password";
    const vaultId = crypto.randomUUID();
    const kdf = {
        algorithm: "argon2id" as const,
        salt: btoa(
            String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
        ),
        opsLimit: 2,
        memLimit: 64 * 1024 * 1024,
    };
    const kek = await deriveArgon2idKey(
        legacyPassword,
        Uint8Array.from(atob(kdf.salt), (c) => c.charCodeAt(0)),
        kdf.opsLimit,
        kdf.memLimit,
    );
    const box = await sealXChaCha(
        masterKey,
        JSON.stringify(["auth-workers:vault-key", vaultId, 1]),
        kek,
    );
    kek.fill(0);
    const envelope: VaultEnvelope = { version: 1, vaultId, kdf, ...box };
    const original = globalThis.fetch.bind(globalThis);
    let migrated = false;
    // The status answers with the envelope it was given, before migration and
    // after it: the page reads the status once, on first paint, and exactly what
    // the shipped Worker would say is what the capture shows.

    // The entries exist either way: the migration re-wraps the key, so the
    // codes are readable before it and after it. Building them here is what
    // lets the capture prove that, instead of describing it.
    const { encryptEntry } =
        await import("@/services/auth-workers/vault/crypto");
    const index: { id: string; revision: number; updatedAt: number }[] = [];
    const boxes = new Map<string, { ciphertext: string; nonce: string }>();
    for (const row of entries.filter(
        ({ sourceId }) => sourceId === LOCAL_SOURCE_ID,
    )) {
        const sealed = await encryptEntry(row, vaultId, 1, masterKey);
        boxes.set(row.id, sealed);
        index.push({ id: row.id, revision: 1, updatedAt: row.updatedAt });
    }

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input == "string"
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url;
        const path = new URL(url, "http://local.invalid").pathname;
        const method = (init?.method ?? "GET").toUpperCase();

        if (path.endsWith("/api/v1/auth/session"))
            return json({ username: "demo-admin" });
        if (path.endsWith("/api/v1/vault/status"))
            return json({
                initialized: true,
                displayName: "Vault",
                entryCount: 0,
                vaultRevision: 0,
                migrated,
            });
        if (path.endsWith("/api/v1/vault/key")) {
            if (method === "GET")
                // Before the migration there is nothing filed under the
                // session, which is exactly what the real Worker answers.
                return migrated
                    ? json({
                          vaultId,
                          key: btoa(String.fromCharCode(...masterKey)),
                      })
                    : json(
                          {
                              code: "VAULT_KEY_MISSING",
                              message:
                                  "This vault has not been migrated to account sign-in yet",
                          },
                          404,
                      );
            // The migration post: the vault stays the same, only the seal and
            // the marker change.
            migrated = true;
            return json({ vaultId, migrated: true });
        }
        if (path.endsWith("/api/v1/vault") && method === "GET")
            return json({
                envelope,
                index: { vaultRevision: index.length, entries: index },
                vaultRevision: index.length,
            });
        if (path.endsWith("/api/v1/vault/entries/batch")) {
            const ids = (
                JSON.parse(String(init?.body ?? "{}")) as { ids: string[] }
            ).ids;
            return json({
                entries: ids
                    .map((id) => {
                        const found = boxes.get(id);
                        return found && { id, ...found, revision: 1 };
                    })
                    .filter(Boolean),
                missing: ids.filter((id) => !boxes.has(id)),
            });
        }
        if (path.endsWith("/api/v1/vault/settings"))
            return json({ box: null, revision: 0 });
        // The harness envelope is what a post-migration page opens:
        return await original(input, init);
    };

    return { legacyPassword, migrated: false, envelope };
};

export const demoVaultPassword = masterKey;
