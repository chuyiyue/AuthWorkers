import { afterEach, expect, it, vi } from "vitest";
import {
    applyImportPlan,
    createScopedBackup,
    downloadWebDavBackup,
    exportPlaintext,
    folderWebDavUrl,
    previewRestore,
    previewWebDavRestore,
    RestorePasswordRequired,
    selectBackupEntries,
    uploadWebDavBackup,
    type ExportEntry,
} from "../src/services/auth-workers/export/types";

const sourceId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const local: ExportEntry = {
    id: "fixture",
    issuer: "Test",
    account: "test@example.invalid",
    secret: "MZXW6===",
    type: "totp",
    digits: 6,
    algorithm: "SHA1",
    period: 30,
    createdAt: 1,
    updatedAt: 2,
    note: '\'test, "quoted"\nsecond line',
    trashedAt: 2,
    syncWithEnte: false,
};
const ente = { ...local, sourceId, syncTargetSourceId: sourceId };
const other = { ...local, sourceId: otherId };
const target = {
    url: folderWebDavUrl,
    username: "test",
    password: "fixture-only",
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it("selects local, an Ente source, multiple sources and all entries", () => {
    const rows = [local, ente, other];
    const select = (...sourceIds: string[]) =>
        selectBackupEntries(rows, { kind: "sources", sourceIds });
    expect(select("kv")).toEqual([local]);
    expect(select(sourceId)).toEqual([ente]);
    expect(select("kv", otherId)).toEqual([local, other]);
    expect(selectBackupEntries(rows, { kind: "all" })).toEqual(rows);
});

it.each(["json", "csv", "authbackup"] as const)(
    "round-trips partitioned %s and scopes conflict writes",
    async (format) => {
        const password = "fixture-only";
        const file = await createScopedBackup(
            [local, ente, other],
            { kind: "sources", sourceIds: ["kv", sourceId] },
            format === "authbackup"
                ? { format, password }
                : { format, acknowledgePlaintext: true },
            new Date("2026-12-22T00:00:00Z"),
        );
        expect(file.filename).toContain(
            "multi-source-" + format + "-2026-12-22",
        );
        if (format === "authbackup") {
            await expect(
                previewRestore(file.content, []),
            ).rejects.toBeInstanceOf(RestorePasswordRequired);
        }
        const restored = await previewRestore(file.content, [], { password });
        expect(restored.plan.additions.map(({ entry }) => entry)).toEqual([
            { ...local, sourceId: "kv" },
            ente,
        ]);
        const existing = [
            { ...local, secret: "MY======" },
            { ...ente, secret: "MY======" },
        ];
        const { plan } = await previewRestore(file.content, existing, {
            password,
        });
        expect(plan.conflicts).toHaveLength(2);
        expect(applyImportPlan(plan, "overwrite")).toHaveLength(2);
        expect(applyImportPlan(plan, "overwrite", new Set([1]))).toEqual([
            { action: "update", targetId: ente.id, entry: ente },
        ]);
    },
);

it("previews portable text and restores Ente trash into an explicit destination", async () => {
    const text = exportPlaintext([local], "ente-text").content;
    const { plan } = await previewRestore(text + "otpauth://invalid\n", [], {
        now: 7,
        destinationSourceId: sourceId,
    });
    expect(plan.additions[0]?.entry).toMatchObject({ sourceId, trashedAt: 7 });
    expect(plan.invalid).toHaveLength(1);
    await expect(
        createScopedBackup(
            [ente],
            { kind: "all" },
            { format: "otpauth", acknowledgePlaintext: true },
        ),
    ).rejects.toThrow("drops source partitions");
});

it("recognizes source-backed experimental Aegis and 2FAS fixtures", async () => {
    const { secret, issuer, account } = local;
    const aegis = {
        version: 1,
        header: { slots: null, params: null },
        db: {
            version: 3,
            entries: [
                {
                    issuer,
                    name: account,
                    type: "hotp",
                    info: { secret, algo: "SHA1", digits: 6, counter: 9 },
                },
            ],
        },
    };
    const twoFas = {
        schemaVersion: 4,
        services: [
            {
                name: account,
                secret,
                updatedAt: 2,
                otp: {
                    issuer,
                    account,
                    tokenType: "HOTP",
                    algorithm: "SHA1",
                    digits: 6,
                    counter: 9,
                },
            },
        ],
    };
    for (const [format, fixture] of [
        ["aegis", aegis],
        ["2fas", twoFas],
    ] as const) {
        const preview = await previewRestore(JSON.stringify(fixture), []);
        expect(preview).toMatchObject({ format, experimental: true });
        expect(preview.plan.additions[0]?.entry).toMatchObject({
            issuer,
            account,
            type: "hotp",
            counter: 9,
        });
    }
});

it("uploads to the collection and previews a downloaded backup", async () => {
    const file = exportPlaintext([local], "json");
    const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response(null, { status: 201 }))
        .mockResolvedValueOnce(new Response(file.content));
    vi.stubGlobal("fetch", fetch);
    await expect(uploadWebDavBackup(target, file)).resolves.toBe(file.filename);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBeInstanceOf(URL);
    expect((url as URL).href).toBe(folderWebDavUrl + "/" + file.filename);
    expect(init).toMatchObject({
        method: "PUT",
        body: file.content,
        redirect: "error",
        credentials: "omit",
    });
    expect(new Headers(init?.headers).get("If-None-Match")).toBe("*");
    await expect(
        previewWebDavRestore(target, file.filename, []),
    ).resolves.toMatchObject({ format: "json" });
});

it("backs off and stops after three transient failures", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(() =>
        Promise.resolve(new Response(null, { status: 503 })),
    );
    vi.stubGlobal("fetch", fetch);
    const assertion = expect(
        downloadWebDavBackup(target, "backup.json"),
    ).rejects.toThrow("3 attempt(s)");
    await vi.advanceTimersByTimeAsync(499);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(3);
});

it.each([401, 429])("stops immediately on HTTP %s", async (status) => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status })));
    vi.stubGlobal("fetch", fetch);
    await expect(downloadWebDavBackup(target, "backup.json")).rejects.toThrow(
        "1 attempt(s)",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
});
