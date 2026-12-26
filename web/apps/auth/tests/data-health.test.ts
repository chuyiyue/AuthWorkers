import { expect, test } from "vitest";
import { inspectDataHealth } from "../src/services/auth-workers/sync/data-health";
import { decodeDiff } from "../src/services/auth-workers/sync/pull";
import type { VaultEntry } from "../src/services/auth-workers/vault/types";
import { formatOtpAuthUri } from "../src/services/auth-workers/vault/otp";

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

test("reports unbound, expired and partial sources with exact counts", async () => {
    const row = (id: string, patch: Partial<VaultEntry> = {}) => ({
        revision: 1,
        entry: {
            id,
            issuer: "Synthetic",
            account: "alpha",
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
    // A retired Ente link protects its row from a keep/candidate verdict.
    const rows = [
        row("plain"),
        row("retired", {
            retiredEnteLinks: [{ sourceId: "partial", entityId: "gone" }],
        }),
    ];
    const remote = (
        id: string,
        createdAt: number | undefined,
        trashed = false,
    ) => ({
        id,
        updatedAt: 9000,
        ...(createdAt !== undefined && { createdAt }),
        data: formatOtpAuthUri({
            issuer: "Synthetic",
            account: "alpha",
            secret: "MY======",
            type: "totp",
            digits: 6,
            period: 30,
            algorithm: "SHA1",
            ...(trashed && { extra: { codeDisplay: { trashed: true } } }),
        }),
    });
    const partial = await decodeDiff({
        entities: [
            remote("known-one", 1000),
            remote("known-two", undefined, true),
            { id: "broken", updatedAt: 9000, data: null },
        ],
        tombstones: [{ id: "removed", updatedAt: 9 }],
    });
    const result = await inspectDataHealth(
        rows,
        ["unbound", "expired", "partial"].map((id) => ({
            sourceId: id,
            name: id,
        })),
        async (id) =>
            id === "partial" ? partial : (id as "unbound" | "expired"),
    );
    expect(result.kv).toMatchObject({ total: 2, trashed: 0, duplicates: 1, extra: 1 });
    expect(result.kv.groups[0]?.rows).toMatchObject([
        { id: "plain", advice: "keep" },
        { id: "retired", advice: "review", referenced: true },
    ]);
    expect(result.ente[0]).toEqual({
        sourceId: "unbound",
        name: "unbound",
        status: "unbound",
    });
    expect(result.ente[1]).toEqual({
        sourceId: "expired",
        name: "expired",
        status: "expired",
    });
    // One entity failed to decode, so the source is partial, never "ok";
    // the tombstone is not counted in the total and the trashed row is.
    expect(result.ente[2]).toMatchObject({
        status: "partial",
        unreadable: 1,
        summary: { total: 3, trashed: 1, duplicates: 1, extra: 1 },
        cross: { bothMany: 1, kvMany: 0, enteMany: 0, one: 0 },
    });
    // A missing creation time makes the whole Ente group a manual review.
    const ente = result.ente[2];
    if (!ente || !("summary" in ente)) throw new Error("expected a summary");
    expect(ente.summary.groups[0]?.rows).toMatchObject([
        { id: "known-on", advice: "review", trashed: false },
        { id: "known-tw", advice: "review", trashed: true },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/secret|otpauth|MY======/);
});
