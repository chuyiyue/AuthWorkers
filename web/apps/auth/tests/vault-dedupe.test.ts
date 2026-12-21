import { expect, test } from "vitest";
import {
    groupDuplicateCodes,
    sameCode,
} from "../src/services/auth-workers/vault/dedupe";
import { syncTargetsFor } from "../src/services/auth-workers/vault/destinations";
import type {
    VaultEntry,
    VaultProvider,
} from "../src/services/auth-workers/vault/types";

const base: VaultEntry = {
    issuer: "Synthetic",
    account: "fixture",
    secret: "MY======",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
    id: "one",
    sourceId: "kv",
    syncWithEnte: false,
    syncState: "local-only",
    origin: "kv",
    createdAt: 1,
    updatedAt: 1,
};

const entry = (patch: Partial<VaultEntry>): VaultEntry => ({
    ...base,
    ...patch,
});

const ente: VaultProvider = {
    id: "ente-account",
    type: "ente",
    displayName: "Synthetic account",
    mode: "backup",
    syncStatus: "idle",
};
const displayOnly: VaultProvider = {
    ...ente,
    id: "display-only",
    mode: "display",
};
const kv: VaultProvider = {
    id: "kv",
    type: "kv",
    displayName: "Vault",
    syncStatus: "idle",
};

test("two sources holding the same code collapse to one card", () => {
    const groups = groupDuplicateCodes([
        entry({ id: "kv-copy", sourceId: "kv" }),
        entry({ id: "ente-copy", sourceId: "ente-account", origin: "ente" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.sourceIds).toEqual(["kv", "ente-account"]);
    expect(groups[0]!.duplicate).toBe(true);
    // The first entry stays the editable one, so the list does not reorder.
    expect(groups[0]!.entry.id).toBe("kv-copy");
});

test("a differing secret, account, period, digits or algorithm stays separate", () => {
    const variants: VaultEntry[] = [
        entry({ id: "secret", secret: "MY======".replace("MY", "MZ") }),
        entry({ id: "account", account: "other" }),
        entry({ id: "period", period: 60 }),
        entry({ id: "digits", digits: 8 }),
        entry({ id: "issuer", issuer: "Other" }),
        entry({ id: "algorithm", algorithm: "SHA256" }),
    ];
    const groups = groupDuplicateCodes([entry({ id: "base" }), ...variants]);
    expect(groups).toHaveLength(variants.length + 1);
    expect(groups.every((group) => !group.duplicate)).toBe(true);
});

test("cosmetic differences do not split one code", () => {
    // Case and padding around the labels are cosmetic; the code is the same.
    expect(
        sameCode(
            entry({ id: "a", issuer: "Synthetic", account: "Fixture" }),
            entry({ id: "b", issuer: " synthetic ", account: "fixture" }),
        ),
    ).toBe(true);
});

test("a trashed copy still matches its live twin", () => {
    const groups = groupDuplicateCodes([
        entry({ id: "live" }),
        entry({ id: "trashed", trashedAt: 10 }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.entries.map(({ id }) => id)).toEqual(["live", "trashed"]);
});

test("destinations never include the entry's own source, display-only or disconnected sources", () => {
    const targets = syncTargetsFor({ sourceId: "kv" }, [
        kv,
        ente,
        displayOnly,
        { ...ente, id: "offline", disconnected: true },
    ]);
    expect(targets.map(({ id }) => id)).toEqual(["ente-account"]);
});

test("an Ente entry is not offered its own account as a destination", () => {
    const targets = syncTargetsFor({ sourceId: "ente-account" }, [
        kv,
        ente,
        displayOnly,
    ]);
    expect(targets.map(({ id }) => id)).toEqual(["kv"]);
});

test("a synced copy has no destinations, so copies cannot nest", () => {
    expect(
        syncTargetsFor({ sourceId: "kv", syncSourceEntry: "parent" }, [
            kv,
            ente,
        ]),
    ).toEqual([]);
    expect(
        syncTargetsFor({ sourceId: "kv", syncCopyOf: "marker" }, [kv, ente]),
    ).toEqual([]);
});
