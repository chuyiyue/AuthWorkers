import { expect, test, vi } from "vitest";
import {
    createSyncEngine,
    type EnteRecord,
    type SyncPorts,
    type SyncRow,
} from "../src/services/auth-workers/sync/engine";
import {
    formatOtpAuthUri,
    parseOtpAuthUri,
} from "../src/services/auth-workers/vault/otp";
import type { VaultEntry } from "../src/services/auth-workers/vault/types";

const otp = {
    issuer: "Synthetic",
    account: "fixture",
    secret: "MY======",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
} as const;

function fixture(enabled = true) {
    const kv = new Map<string, SyncRow>();
    const ente = new Map<string, EnteRecord>();
    let version = 0;
    const remote = (id: string, issuer: string, trashed = false) => {
        const value = {
            id,
            version: ++version,
            uri: formatOtpAuthUri({
                ...otp,
                issuer,
                extra: { codeDisplay: { trashed } },
            }),
        };
        ente.set(id, value);
        return value;
    };
    const write = vi.fn<NonNullable<SyncPorts["writeEnte"]>>((action) => {
        const id = action.kind === "create" ? "exported" : action.expected.id;
        if (action.kind !== "create")
            expect(ente.get(id)?.version).toBe(action.expected.version);
        const value = { id, uri: action.uri, version: ++version };
        ente.set(id, value);
        return Promise.resolve(value);
    });
    const engine = createSyncEngine(
        {
            list: () => [...kv.values()],
            sourceId: "fixture-source",
            save: async (entry, expected) => {
                expect(kv.get(entry.id)?.revision ?? 0).toBe(expected);
                kv.set(entry.id, { entry, revision: expected + 1 });
                return Promise.resolve();
            },
            readEnte: () => Promise.resolve([...ente.values()]),
            writeEnte: write,
        },
        enabled ? { enteWrite: true, enteDelete: true } : undefined,
    );
    const add = (syncWithEnte = true) =>
        kv.set("local", {
            revision: 1,
            entry: {
                ...otp,
                id: "local",
                sourceId: "kv",
                syncTargetSourceId: "fixture-source",
                syncWithEnte,
                syncState: syncWithEnte ? "pending" : "local-only",
                origin: "kv",
                updatedAt: 1,
                createdAt: 1,
            },
        });
    const edit = (patch: Partial<VaultEntry>) => {
        const { entry, revision } = kv.get("local")!;
        kv.set("local", {
            revision: revision + 1,
            entry: { ...entry, updatedAt: entry.updatedAt + 1, ...patch },
        });
    };
    return { ...engine, add, edit, remote, kv, ente, write };
}

test("creates, edits, trashes and restores in both directions", async () => {
    const f = fixture();
    f.add();
    f.remote("incoming", "From Ente", true);
    expect((await f.syncNow()).log.map(({ action }) => action)).toEqual([
        "create",
        "import",
    ]);
    expect(
        [...f.kv.values()].find(
            ({ entry }) => entry.enteEntityId === "incoming",
        )?.entry.trashedAt,
    ).toEqual(expect.any(Number));
    f.edit({ issuer: "Local edit" });
    expect((await f.syncNow()).log[0]?.action).toBe("update");
    f.edit({ trashedAt: 3 });
    expect((await f.syncNow()).log[0]?.action).toBe("trash");
    f.edit({ trashedAt: null });
    expect((await f.syncNow()).log[0]?.action).toBe("restore");
    f.remote("exported", "Remote edit", true);
    await f.syncNow();
    expect(f.kv.get("local")?.entry.issuer).toBe("Remote edit");
    expect(typeof f.kv.get("local")?.entry.trashedAt).toBe("number");
    f.remote("exported", "Remote restore");
    await f.syncNow();
    expect(f.kv.get("local")?.entry).toMatchObject({
        issuer: "Remote restore",
        trashedAt: null,
    });
    expect((await f.syncNow()).log).toEqual([]);
});

test("gates writes and handles opt-out with explicit confirmation", async () => {
    const disabled = fixture(false);
    disabled.add();
    disabled.remote("incoming", "Imported");
    expect(await disabled.syncNow()).toMatchObject({
        pending: 1,
        log: [
            { action: "create", result: "pending" },
            { action: "import", result: "applied" },
        ],
    });
    expect(disabled.write).not.toHaveBeenCalled();
    const f = fixture();
    f.add(false);
    await f.syncNow();
    expect(f.write).not.toHaveBeenCalled();
    f.edit({ syncWithEnte: true });
    await f.syncNow();
    f.edit({ syncWithEnte: false });
    expect((await f.syncNow()).detachConfirmations).toEqual(["local"]);
    expect(f.write).toHaveBeenCalledTimes(1);
    f.edit({ enteDetach: "keep" });
    await f.syncNow();
    expect(f.write).toHaveBeenCalledTimes(1);
    f.edit({ enteDetach: "trash" });
    await f.syncNow();
    expect(f.write.mock.lastCall?.[0].kind).toBe("trash");
    expect(f.kv.get("local")?.entry.trashedAt).toBeUndefined();
});

test("requires explicit resolution for concurrent edits and keeps both safely", async () => {
    const f = fixture();
    f.add();
    await f.syncNow();
    f.edit({ issuer: "Local edit" });
    f.remote("exported", "Remote edit");
    const result = await f.syncNow();
    expect(result.conflicts).toBe(1);
    expect(result.log[0]).toMatchObject({
        result: "conflict",
        conflict: { reason: "both-changed" },
    });
    expect(JSON.stringify(result)).not.toContain(otp.secret);
    expect(f.write).toHaveBeenCalledTimes(1);
    const resolved = await f.resolveConflict(
        result.conflictItems[0]!,
        "keep-both",
    );
    expect(resolved.conflicts).toBe(0);
    expect(f.kv.get("local")?.entry.issuer).toBe("Remote edit");
    expect(
        [...f.kv.values()].some(
            ({ entry }) => entry.issuer === "Local edit" && !entry.syncWithEnte,
        ),
    ).toBe(true);
    const exported = f.ente.get("exported");
    expect(
        exported && !exported.deleted && parseOtpAuthUri(exported.uri).issuer,
    ).toBe("Remote edit");
});

test("retains a terminal Ente deletion in the KV trash", async () => {
    const f = fixture();
    f.add();
    await f.syncNow();
    f.ente.set("exported", { id: "exported", version: 9, deleted: true });
    await f.syncNow();
    expect(f.kv.get("local")?.entry.enteTombstone).toBe(true);
    expect(typeof f.kv.get("local")?.entry.trashedAt).toBe("number");
    expect(f.write).toHaveBeenCalledTimes(1);
});

test("same OTP and entity ID can be imported from separate accounts", async () => {
    const first = fixture(false);
    const remote = first.remote("same", "Synthetic");
    await first.syncNow();
    const second = createSyncEngine({
        sourceId: "other-account",
        list: () => [...first.kv.values()],
        save: (entry, expected) => {
            expect(expected).toBe(0);
            first.kv.set(entry.id, { entry, revision: 1 });
            return Promise.resolve();
        },
        readEnte: () => Promise.resolve([remote]),
    });
    const result = await second.syncNow();
    expect(result.conflicts).toBe(0);
    expect([...first.kv.values()].map(({ entry }) => entry.sourceId)).toEqual([
        "fixture-source",
        "other-account",
    ]);
});

test("old target requests confirmation and queues confirmed trash with flags off", async () => {
    const f = fixture(false);
    const remote = f.remote("old", "Synthetic");
    f.add();
    f.edit({
        syncTargetSourceId: "new-account",
        retiredEnteLinks: [
            {
                sourceId: "fixture-source",
                entityId: remote.id,
                version: remote.version,
            },
        ],
    });
    expect((await f.syncNow()).targetChangeConfirmations).toEqual([
        { id: "local", sourceId: "fixture-source" },
    ]);
    f.edit({
        retiredEnteLinks: [
            {
                sourceId: "fixture-source",
                entityId: remote.id,
                version: remote.version,
                choice: "trash",
            },
        ],
    });
    expect((await f.syncNow()).log).toEqual([
        expect.objectContaining({ action: "trash", result: "pending" }),
    ]);
    expect(f.write).not.toHaveBeenCalled();
    expect(f.kv.size).toBe(1);
});

test("a multi-target entry is written to every source it names", async () => {
    const f = fixture();
    f.add();
    f.edit({ syncTargetSourceIds: ["fixture-source", "second-source"] });
    // The engine only acts on its own source, and still pushes here.
    expect((await f.syncNow()).log[0]?.action).toBe("create");
});

test("a mirrored copy is never pushed onward, so syncing cannot chain", async () => {
    const f = fixture();
    f.add();
    f.edit({
        // The copy names this source too, but the copy marker wins: it was
        // produced by a sync, so pushing it would make a loop.
        syncTargetSourceIds: ["fixture-source"],
        mirroredFromEntryId: "original",
        mirroredFromSourceId: "fixture-source",
    });
    const result = await f.syncNow();
    expect(result.log).toEqual([]);
    // The source it came from is imported, not the copy re-pushed.
    expect(f.ente.size).toBe(0);
});

test("a single legacy target still syncs when the list is absent", async () => {
    const f = fixture();
    f.add();
    const { entry, revision } = f.kv.get("local")!;
    f.kv.set("local", {
        revision,
        entry: { ...entry, syncTargetSourceIds: undefined },
    });
    expect((await f.syncNow()).log[0]?.action).toBe("create");
});
