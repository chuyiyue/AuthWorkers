import { expect, test } from "vitest";
import {
    displayIdentity,
    groupEntriesForDisplay,
    showsSourceMarks,
} from "../src/components/auth-workers/entry-grouping";
import type { VaultEntry } from "../src/services/auth-workers/vault/types";

/**
 * The display merge: one card per code, two rows kept in storage.
 */

const base: VaultEntry = {
    sourceId: "kv",
    id: "a",
    issuer: "GitHub",
    account: "you@example.com",
    secret: "JBSWY3DPEHPK3PXP",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
    createdAt: 1,
    updatedAt: 2,
    syncWithEnte: true,
    syncState: "synced",
    origin: "kv",
};

const entry = (patch: Partial<VaultEntry>): VaultEntry => ({
    ...base,
    ...patch,
});

test("the same code from two sources merges, and both sources stay listed", () => {
    const groups = groupEntriesForDisplay([
        entry({ id: "a", sourceId: "kv" }),
        entry({ id: "b", sourceId: "ente-1", origin: "ente", updatedAt: 9 }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.sourceIds.sort()).toEqual(["ente-1", "kv"]);
    expect(groups[0]!.entries).toHaveLength(2);
    // The vault copy is the editable one, so the card renders it.
    expect(groups[0]!.primary.id).toBe("a");
});

test("a different secret, account or issuer stays a separate card", () => {
    const groups = groupEntriesForDisplay([
        entry({ id: "a" }),
        entry({ id: "b", secret: "MFRGGZDFMZTWQ2LK" }),
        entry({ id: "c", account: "other@example.com" }),
        entry({ id: "d", issuer: "GitLab" }),
    ]);
    expect(groups).toHaveLength(4);
});

test("whitespace and case do not split the same code", () => {
    const groups = groupEntriesForDisplay([
        entry({ id: "a" }),
        entry({
            id: "b",
            sourceId: "ente-1",
            issuer: "  github ",
            account: "YOU@example.com ",
            secret: "jbswy3dpehpk3pxp",
        }),
    ]);
    expect(groups).toHaveLength(1);
});

test("different OTP parameters are different codes even with one key", () => {
    expect(displayIdentity(entry({ digits: 6 }))).not.toBe(
        displayIdentity(entry({ digits: 8 })),
    );
    expect(displayIdentity(entry({ period: 30 }))).not.toBe(
        displayIdentity(entry({ period: 60 })),
    );
    expect(displayIdentity(entry({ type: "totp" }))).not.toBe(
        displayIdentity(entry({ type: "hotp" })),
    );
});

test("a single-source view merges nothing", () => {
    // The screen passes one source's rows when a source filter is selected.
    const groups = groupEntriesForDisplay([
        entry({ id: "a" }),
        entry({ id: "b" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.sourceIds).toEqual(["kv"]);
});

test("the card key is stable whichever copy arrives first", () => {
    const forward = groupEntriesForDisplay([
        entry({ id: "a", sourceId: "kv" }),
        entry({ id: "b", sourceId: "ente-1" }),
    ]);
    const reverse = groupEntriesForDisplay([
        entry({ id: "b", sourceId: "ente-1" }),
        entry({ id: "a", sourceId: "kv" }),
    ]);
    expect(forward[0]!.key).toBe("a");
    expect(reverse[0]!.key).toBe("a");
});

test("only a conflict card draws source marks", () => {
    // A plain card: one source, one stored row. Nothing to tell apart, so the
    // mark is not drawn and the title row keeps its room.
    const plain = groupEntriesForDisplay([entry({ id: "a" })])[0]!;
    expect(showsSourceMarks(plain.sourceIds, plain.entries.length)).toBe(false);

    // Two sources holding the same code: the marks are what distinguishes the
    // merged card, so they stay.
    const merged = groupEntriesForDisplay([
        entry({ id: "a", sourceId: "kv" }),
        entry({ id: "b", sourceId: "ente-1", origin: "ente" }),
    ])[0]!;
    expect(showsSourceMarks(merged.sourceIds, merged.entries.length)).toBe(
        true,
    );

    // Rows merged out of one source still name it, since the duplicates cannot
    // be told apart by their source alone.
    expect(showsSourceMarks(["kv"], 2)).toBe(true);
    expect(showsSourceMarks(undefined, 0)).toBe(false);
});
