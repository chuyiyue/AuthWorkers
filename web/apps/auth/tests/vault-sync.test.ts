import { expect, test, vi } from "vitest";
import {
    capabilitiesOf,
    createSyncEngine,
    enteCapabilities,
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

test("pulls and edits in both directions but never creates in Ente from a scan", async () => {
    const f = fixture();
    f.add();
    f.remote("incoming", "From Ente", true);
    // Roye 19:21: a scan imports from Ente and writes nothing back. The pending
    // KV row stays pending instead of being created upstream.
    expect((await f.syncNow()).log.map(({ action }) => action)).toEqual([
        "create",
        "import",
    ]);
    expect(f.write).not.toHaveBeenCalled();
    // Still pending and still unmapped: nothing was sent upstream.
    expect(f.kv.get("local")?.entry.syncState).toBe("pending");
    expect(f.kv.get("local")?.entry.enteEntityId).toBeUndefined();
    expect(
        [...f.kv.values()].find(
            ({ entry }) => entry.enteEntityId === "incoming",
        )?.entry.trashedAt,
    ).toEqual(expect.any(Number));
    f.edit({ issuer: "Local edit" });
    expect((await f.syncNow()).log[0]?.action).toBe("create");
    f.edit({ trashedAt: 3 });
    expect((await f.syncNow()).log[0]?.action).toBe("create");
    f.edit({ trashedAt: null });
    expect((await f.syncNow()).log[0]?.action).toBe("create");
    expect(f.write).not.toHaveBeenCalled();
    // The remote side still drives the KV side: an upstream edit is pulled.
    const incoming = [...f.kv.values()].find(
        ({ entry }) => entry.enteEntityId === "incoming",
    )!.entry;
    f.remote("incoming", "Remote edit", false);
    const pulled = await f.syncNow();
    expect(pulled.counts.updated + pulled.counts.added).toBeGreaterThan(0);
    expect(f.kv.get(incoming.id)?.entry.issuer).toBe("Remote edit");
    // The remote edit cleared the trash flag upstream, so the pulled row is live.
    expect(f.kv.get(incoming.id)?.entry.trashedAt).toBeNull();
    f.remote("incoming", "Remote restore");
    await f.syncNow();
    expect(f.kv.get(incoming.id)?.entry).toMatchObject({
        issuer: "Remote restore",
        trashedAt: null,
    });
    expect(f.write).not.toHaveBeenCalled();
});

test("hard-stops every automatic write path, whatever flags the caller asks for", async () => {
    // Pending KV row, a copy row the old code treated as the one writable row,
    // and an Ente-origin row that must never write back to its own source.
    const f = fixture();
    f.add();
    f.edit({ syncDestinationIds: ["fixture-source"] });
    f.kv.set("copy", {
        revision: 1,
        entry: {
            ...otp,
            id: "copy",
            sourceId: "fixture-source",
            origin: "ente",
            syncSourceEntry: "local",
            syncTargetSourceId: "fixture-source",
            syncWithEnte: true,
            syncState: "pending",
            updatedAt: 1,
            createdAt: 1,
        },
    });
    f.remote("originated", "Ente origin");
    const first = await f.syncNow();
    // The Ente row is imported, not pushed back; both KV rows stay pending.
    expect(first.log.map(({ action, result }) => `${action}:${result}`)).toEqual(
        ["create:pending", "create:pending", "import:applied"],
    );
    for (const id of ["local", "copy"]) {
        expect(f.kv.get(id)?.entry.enteEntityId).toBeUndefined();
        expect(f.kv.get(id)?.entry.syncState).toBe("pending");
    }
    expect(f.write).not.toHaveBeenCalled();
    // A second and third scan must still not write.
    await f.syncNow();
    await f.syncNow();
    expect(f.write).not.toHaveBeenCalled();
    // Conflict resolutions reach the same gate: "keep-mine" cannot create.
    expect(enteCapabilities).toEqual({ enteWrite: false, enteDelete: false });
    expect(capabilitiesOf({ enteWrite: true, enteDelete: true })).toEqual({
        enteWrite: false,
        enteDelete: false,
    });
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
    // Opting a row in no longer reaches Ente from a scan.
    f.edit({ syncWithEnte: true });
    await f.syncNow();
    expect(f.write).not.toHaveBeenCalled();
    // An Ente-linked row that is opted out asks the user what to do with the
    // remote copy instead of detaching it on its own.
    f.edit({ enteEntityId: "imported", syncWithEnte: false });
    expect((await f.syncNow()).detachConfirmations).toEqual(["local"]);
    f.edit({ enteDetach: "keep" });
    await f.syncNow();
    expect(f.write).not.toHaveBeenCalled();
    f.edit({ enteDetach: "trash" });
    await f.syncNow();
    // A detach would trash the remote row, so it waits for the user too.
    expect(f.write).not.toHaveBeenCalled();
    expect(f.kv.get("local")?.entry.trashedAt).toBeUndefined();
    expect(f.kv.get("local")?.entry.enteDetach).toBe("trash");
});

test("requires explicit resolution for concurrent edits and keeps both safely", async () => {
    const f = fixture();
    f.add();
    const mapped = f.remote("exported", "Synthetic");
    // A scan cannot create the mapping any more, so the fixture states the
    // relation the old scan used to build: KV row `local` owns `exported`.
    f.edit({
        enteEntityId: mapped.id,
        syncBase: { kvUpdatedAt: 1, kvRevision: 2, enteVersion: mapped.version },
        lastSyncedAt: 1,
        syncState: "synced",
    });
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
    expect(f.write).not.toHaveBeenCalled();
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
    expect(f.write).not.toHaveBeenCalled();
});

test("retains a terminal Ente deletion in the KV trash", async () => {
    const f = fixture();
    // A row that already synced: its base matches, so the upstream delete is
    // not a local/remote conflict.
    f.add();
    const mapped = f.remote("exported", "Synthetic");
    f.edit({
        enteEntityId: mapped.id,
        syncBase: { kvUpdatedAt: 2, kvRevision: 2, enteVersion: mapped.version },
        lastSyncedAt: 1,
        syncState: "synced",
    });
    const before = f.ente.get("exported")!;
    f.ente.set("exported", {
        id: "exported",
        version: "version" in before ? before.version + 1000 : 1000,
        deleted: true,
    });
    await f.syncNow();
    expect(f.kv.get("local")?.entry.enteTombstone).toBe(true);
    expect(typeof f.kv.get("local")?.entry.trashedAt).toBe("number");
    expect(f.write).not.toHaveBeenCalled();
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

test("a multi-target entry is reported pending, not written to the sources it names", async () => {
    const f = fixture();
    f.add();
    f.edit({ syncTargetSourceIds: ["fixture-source", "second-source"] });
    const result = await f.syncNow();
    expect(result.log[0]?.action).toBe("create");
    expect(result.log[0]?.result).toBe("pending");
    expect(f.write).not.toHaveBeenCalled();
    expect(f.ente.size).toBe(0);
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

test("a single legacy target still counts as pending when the list is absent", async () => {
    const f = fixture();
    f.add();
    const { entry, revision } = f.kv.get("local")!;
    f.kv.set("local", {
        revision,
        entry: { ...entry, syncTargetSourceIds: undefined },
    });
    const result = await f.syncNow();
    expect(result.log[0]).toMatchObject({ action: "create", result: "pending" });
    expect(f.write).not.toHaveBeenCalled();
});

test("counts only applied Ente changes in the four result categories", async () => {
    const f = fixture(false);
    f.remote("updated", "Before");
    f.remote("deleted", "Before");
    f.remote("trashed", "Before");
    expect((await f.syncNow()).counts).toEqual({
        added: 3,
        updated: 0,
        deleted: 0,
        trashed: 0,
    });
    f.remote("added", "New");
    f.remote("updated", "After");
    f.remote("trashed", "In trash", true);
    f.ente.set("deleted", { id: "deleted", version: 10, deleted: true });
    f.ente.set("unmapped", { id: "unmapped", version: 11, deleted: true });
    expect((await f.syncNow()).counts).toEqual({
        added: 1,
        updated: 1,
        deleted: 1,
        trashed: 1,
    });
    expect((await f.syncNow()).counts).toEqual({
        added: 0,
        updated: 0,
        deleted: 0,
        trashed: 0,
    });
});

test("a pending copy target is never created upstream by a scan", async () => {
    // The old code created the row in Ente here, which is how one KV entry
    // became several remote entities when an ack was slow or lost. A scan now
    // leaves the row pending and the remote account untouched.
    const f = fixture();
    f.add();
    f.edit({ syncDestinationIds: ["fixture-source"] });
    const result = await f.syncNow();
    expect(f.write).not.toHaveBeenCalled();
    expect(f.ente.size).toBe(0);
    expect(result.counts.added).toBe(0);
    expect(f.kv.get("local")?.entry.syncState).toBe("pending");
    await f.syncNow();
    await f.syncNow();
    expect(f.ente.size).toBe(0);
    expect(f.kv.size).toBe(1);
});
