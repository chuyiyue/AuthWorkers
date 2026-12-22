import { expect, test } from "vitest";
import { inspectDataHealth } from "../src/services/auth-workers/sync/data-health";
import { decodeDiff } from "../src/services/auth-workers/sync/pull";
import type { VaultEntry } from "../src/services/auth-workers/vault/types";

test("groups stored rows, protects references and compares each Ente account independently", async () => {
    const row = (
        id: string,
        account: string,
        patch: Partial<VaultEntry> = {},
    ) => ({
        revision: 1,
        entry: {
            id,
            issuer: "Synthetic",
            account,
            sourceId: "kv",
            type: "totp",
            digits: 6,
            period: 30,
            algorithm: "SHA1",
            secret: "MY======",
            origin: "local",
            createdAt: 1,
            updatedAt: 1,
            ...patch,
        } as VaultEntry,
    });
    const rows = [
        row("linked", "alpha", { enteEntityId: "entity", trashedAt: 2 }),
        row("newer", "alpha", { updatedAt: 12 }),
        row("copy", "alpha", { syncSourceEntry: "newer" }),
        row("older", "beta", { updatedAt: 2 }),
        row("latest", "beta", { updatedAt: 3 }),
        row("trashed", "beta", { updatedAt: 3, trashedAt: 4 }),
        row("later", "beta", { updatedAt: 3, createdAt: 2 }),
        row("single", "gamma"),
        row("one", "delta"),
    ];
    const remote = (id: string, account: string, createdAt: number) => ({
        id,
        updatedAt: 9000,
        createdAt,
        data: `otpauth://totp/Synthetic:${account}?secret=MY======&issuer=Synthetic`,
    });
    const first = await decodeDiff({
        entities: [
            remote("later", "alpha", 3000),
            remote("first", "alpha", 2000),
            remote("beta", "beta", 1000),
            remote("g1", "gamma", 1000),
            remote("g2", "gamma", 2000),
            remote("d1", "delta", 2000),
        ],
        tombstones: [{ id: "removed", updatedAt: 9 }],
    });
    const second = await decodeDiff({
        entities: [remote("other", "alpha", 1000)],
        tombstones: [],
    });
    const result = await inspectDataHealth(
        rows,
        ["first", "second", "failed"].map((id) => ({ sourceId: id, name: id })),
        async (id) => {
            if (id === "failed") throw new Error("Synthetic failure");
            return id === "first" ? first : second;
        },
    );
    expect(result.kv).toMatchObject({
        total: 9,
        trashed: 2,
        duplicates: 2,
        extra: 5,
    });
    expect(result.kv.groups[0]?.rows).toMatchObject([
        { id: "linked", advice: "keep" },
        { id: "newer", advice: "review", referenced: true },
        { id: "copy", advice: "candidate", copy: true },
    ]);
    expect(result.kv.groups[1]?.rows[0]).toMatchObject({
        id: "latest",
        advice: "keep",
    });
    expect(result.ente).toMatchObject([
        {
            status: "ok",
            cross: { bothMany: 1, kvMany: 1, enteMany: 1, one: 1 },
            summary: {
                total: 6,
                duplicates: 2,
                extra: 2,
                groups: [
                    {
                        rows: [
                            { id: "first", advice: "keep" },
                            { id: "later", advice: "candidate" },
                        ],
                    },
                    { account: "gamma" },
                ],
            },
        },
        {
            status: "ok",
            summary: { total: 1, duplicates: 0 },
            cross: { kvMany: 1 },
        },
        { status: "error" },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/secret|otpauth|MY======/);
});
