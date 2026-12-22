/**
 * Screenshot harness for the export and backup screens.
 *
 * The real page reads the KV vault through the KV line's session module and the
 * flags through the Worker's `/api/v1/config`. Neither exists on this branch or
 * in a screenshot run, so this module answers both with synthetic data: a signed
 * in admin session, an unlocked vault with a handful of made-up codes, and a
 * capability snapshot with every flag off, which is what the deployed Worker
 * reports today.
 *
 * It is imported by the screenshot page (`src/pages/export-demo.tsx`), never by
 * the app. That page is a local harness: it installs this module only when
 * `next dev` set `NEXT_PUBLIC_EXPORT_DEMO=1`, which no deployment does, so a
 * deployed build renders it as a plain "not available" screen instead of a
 * signed-in vault. Every entry here uses the same placeholder secret, so any
 * code the page could ever render from it is display-only.
 */
import type { ExportSourceReading } from "../../components/auth-workers/export-sources";
import type { ExportEntry } from "../../services/auth-workers/export/types";

const secret = "JBSWY3DPEHPK3PXP";

/** A stable instant, so two screenshot runs produce the same page. */
const t0 = 1_765_000_000_000;

const demoEntries: ExportEntry[] = [
    {
        id: "demo-kv-1",
        sourceId: "kv",
        issuer: "Example Bank",
        account: "demo.user@example.com",
        secret,
        type: "totp",
        digits: 6,
        period: 30,
        algorithm: "SHA1",
        tags: ["finance"],
        pinned: true,
        createdAt: t0,
        updatedAt: t0,
        syncWithEnte: true,
    },
    {
        id: "demo-kv-2",
        sourceId: "kv",
        issuer: "Example Host",
        account: "ops@example.com",
        secret,
        type: "totp",
        digits: 6,
        period: 30,
        algorithm: "SHA1",
        tags: ["work", "infra"],
        createdAt: t0,
        updatedAt: t0,
        syncWithEnte: false,
    },
    {
        id: "demo-kv-3",
        sourceId: "kv",
        issuer: "Example Mail",
        account: "demo.user@example.com",
        secret,
        type: "totp",
        digits: 6,
        period: 30,
        algorithm: "SHA256",
        tags: [],
        createdAt: t0,
        updatedAt: t0,
        syncWithEnte: true,
    },
    {
        id: "demo-kv-4",
        sourceId: "kv",
        issuer: "Example Vault",
        account: "counter@example.com",
        secret,
        type: "hotp",
        digits: 6,
        period: 30,
        counter: 7,
        algorithm: "SHA1",
        tags: ["infra"],
        createdAt: t0,
        updatedAt: t0,
        syncWithEnte: true,
    },
    {
        id: "demo-kv-5",
        sourceId: "kv",
        issuer: "Example Cycle",
        account: "cycling@example.com",
        secret,
        type: "totp",
        digits: 8,
        period: 60,
        algorithm: "SHA512",
        tags: [],
        createdAt: t0,
        updatedAt: t0,
        syncWithEnte: true,
        // One entry in the trash, so the backup summary has something to count.
        trashedAt: t0,
    },
];

/** A bound Ente source: a v4 UUID is a valid partition id, as `isSourceId` asks. */
const demoEnteSourceId = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

/**
 * Two partitions, because the backup scope and the restore destination are both
 * choices between sources: one vault and one bound Ente account is the smallest
 * fixture that renders those choices as more than a single row.
 */
const demoEnteEntries: ExportEntry[] = [
    {
        id: "demo-ente-1",
        sourceId: demoEnteSourceId,
        issuer: "Dev Console",
        account: "demo.user@example.com",
        secret,
        type: "totp",
        digits: 6,
        period: 30,
        algorithm: "SHA1",
        tags: ["work"],
        pinned: false,
        createdAt: t0,
        updatedAt: t0,
        syncWithEnte: true,
    },
    {
        id: "demo-ente-2",
        sourceId: demoEnteSourceId,
        issuer: "Example Mail",
        account: "demo.user@example.com",
        secret,
        type: "totp",
        digits: 6,
        period: 30,
        algorithm: "SHA1",
        tags: [],
        pinned: false,
        createdAt: t0,
        updatedAt: t0,
        syncWithEnte: true,
    },
];

export const demoReadings = (): ExportSourceReading[] => [
    {
        sourceId: "kv",
        kind: "kv",
        label: "kv",
        status: "ready",
        entries: demoEntries,
    },
    {
        sourceId: demoEnteSourceId,
        kind: "ente",
        label: "Ente Auth",
        status: "ready",
        entries: demoEnteEntries,
    },
];

/** The Worker's answer to `GET /api/v1/config`, flags all off. */
const demoConfig = {
    success: true,
    data: {
        appName: "Auth Workers",
        version: "0.2.0",
        allowRegistration: false,
        capabilities: {
            enteOfficialExport: {
                enabled: false,
                enableWhen:
                    "移动端 TXT 与 v1 加密 JSON 已按固定源码实现。使用 Ente 测试账号验证真实往返后启用。",
            },
        },
    },
};

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });

/**
 * Installs the harness over `fetch`. Only the two routes the page asks for are
 * answered; anything else falls through to the network so a stray request shows
 * up as a failing request rather than a silent fixture.
 */
export const installDemoFetch = () => {
    const original = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input == "string"
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url;
        const path = url.startsWith("http")
            ? new URL(url).pathname
            : url.split("?")[0]!;
        if (path.endsWith("/api/v1/config")) return json(demoConfig);
        if (path.endsWith("/api/v1/auth/session"))
            return json({ success: true, data: { username: "demo-admin" } });
        return await original(input, init);
    };
};

/**
 * Installs both halves of the harness: the fetch answers and the vault reader.
 * Imported lazily by the demo route, so neither this module nor the fixture
 * entries are part of any other page's bundle.
 */
export const installExportDemo = async () => {
    installDemoFetch();
    const { setDemoSourceReadings } = await import("./export-sources");
    setDemoSourceReadings(demoReadings);
};
