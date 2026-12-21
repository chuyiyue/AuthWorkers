import { expect, test } from "vitest";
import {
    DIFF_MAX_PAGE_SIZE,
    pageEnteDiff,
    type DiffPage,
} from "../src/services/auth-workers/sync/diff";
import { decodeDiff } from "../src/services/auth-workers/sync/pull";
import { formatOtpAuthUri } from "../src/services/auth-workers/vault/otp";

/**
 * Synthetic Ente Auth fixtures.
 *
 * Everything here is invented: the issuer names are placeholders, the secrets
 * are the documented `MY======` fixture, and no request leaves the process. The
 * point is to pin the pagination and counting rules the brief asks about, so a
 * regression fails here instead of on a real account.
 */

const otp = {
    issuer: "Synthetic",
    account: "fixture",
    secret: "MY======",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
} as const;

const uri = (issuer: string) => formatOtpAuthUri({ ...otp, issuer });

const change = (
    id: string,
    updatedAt: number,
    data: string | null = uri(id),
    isDeleted = false,
) => ({
    id,
    updatedAt,
    encryptedData: isDeleted ? null : data,
    header: isDeleted ? null : "fixture-header",
    isDeleted,
});

/** A server that answers from a scripted list of pages and records cursors. */
function scripted(pages: DiffPage[]) {
    const cursors: { sinceTime: number; limit: number }[] = [];
    const fetchPage = (sinceTime: number, limit: number) => {
        cursors.push({ sinceTime, limit });
        return Promise.resolve(pages.shift() ?? { diff: [] });
    };
    return { fetchPage, cursors };
}

test("pages past the first page instead of showing only the newest slice", async () => {
    const { fetchPage, cursors } = scripted([
        { diff: [change("a", 10), change("b", 20)] },
        { diff: [change("c", 30)] },
        { diff: [] },
    ]);
    const result = await pageEnteDiff(fetchPage);
    expect(cursors).toEqual([
        { sinceTime: 0, limit: 2500 },
        { sinceTime: 20, limit: 2 },
        { sinceTime: 30, limit: 1 },
    ]);
    expect(result.entities.map(({ id }) => id)).toEqual(["a", "b", "c"]);
    expect(result.pages).toBe(3);
});

test("reads a change that shares the cursor microsecond", async () => {
    // `b` and `c` share timestamp 20. A client that advanced to 21 would lose
    // whichever landed second, so the cursor stops at the boundary value.
    const { fetchPage, cursors } = scripted([
        { diff: [change("a", 10), change("b", 20)] },
        { diff: [change("c", 20)] },
        { diff: [] },
    ]);
    const result = await pageEnteDiff(fetchPage);
    expect(cursors.map(({ sinceTime }) => sinceTime)).toEqual([0, 20, 20]);
    expect(result.entities.map(({ id }) => id).sort()).toEqual(["a", "b", "c"]);
});

test("fails with cursor when one page cannot move the cursor", async () => {
    // A full page of rows that all share one timestamp cannot advance the
    // cursor, and even the widest page cannot hold the bucket, so the read
    // stops with a named failure instead of looping or ending early.
    const same = Array.from({ length: DIFF_MAX_PAGE_SIZE }, (_, index) =>
        change(`row-${index}`, 5),
    );
    const cursors: { sinceTime: number; limit: number }[] = [];
    const fetchPage = (sinceTime: number, limit: number) => {
        cursors.push({ sinceTime, limit });
        return Promise.resolve({ diff: same });
    };
    await expect(pageEnteDiff(fetchPage)).rejects.toMatchObject({
        failure: { kind: "cursor" },
    });
    expect(cursors).toEqual([
        { sinceTime: 0, limit: 2500 },
        { sinceTime: 5, limit: 2500 },
        { sinceTime: 5, limit: DIFF_MAX_PAGE_SIZE },
    ]);
});

test("caps runaway paging instead of looping forever", async () => {
    let timestamp = 0;
    const fetchPage = (_sinceTime: number, limit: number) =>
        Promise.resolve({
            diff: Array.from({ length: limit }, (_, index) =>
                change(`row-${timestamp}-${index}`, ++timestamp),
            ),
        });
    await expect(pageEnteDiff(fetchPage, 3)).rejects.toMatchObject({
        failure: { kind: "cursor" },
    });
    expect(DIFF_MAX_PAGE_SIZE).toBe(5000);
});

test("counts pulled, shown, trashed, failed and removed separately", async () => {
    const { fetchPage } = scripted([
        {
            diff: [
                change("live-1", 1),
                change("live-2", 2),
                change(
                    "trashed",
                    3,
                    formatOtpAuthUri({
                        ...otp,
                        extra: { codeDisplay: { trashed: true } },
                    }),
                ),
                change("bad-payload", 4, "not-an-otpauth-uri"),
                change("unreadable", 5, "ciphertext-that-will-not-decrypt"),
                change("gone", 6, null, true),
            ],
        },
        { diff: [] },
    ]);
    const read = await pageEnteDiff(fetchPage);
    const decoded = await decodeDiff(read, ({ id, encrypted }) => {
        if (id === "unreadable")
            return Promise.reject(new Error("fixture decryption failure"));
        return Promise.resolve(encrypted?.encryptedData ?? null);
    });
    expect(decoded.counts).toEqual({
        pulled: 6,
        shown: 2,
        trash: 1,
        failed: 2,
        removed: 1,
    });
    expect(decoded.failures).toEqual([
        { id: "bad-payload", reason: "decode" },
        { id: "unreadable", reason: "decrypt" },
    ]);
    // A deleted row becomes a tombstone, never a live record.
    expect(decoded.live.map(({ id }) => id)).toEqual([
        "live-1",
        "live-2",
        "trashed",
    ]);
    expect(decoded.records.find(({ id }) => id === "gone")).toMatchObject({
        deleted: true,
    });
});

test("keeps every OTP type instead of filtering to TOTP", async () => {
    const types = ["totp", "hotp", "steam"] as const;
    const { fetchPage } = scripted([
        {
            diff: types.map((type, index) =>
                change(
                    type,
                    index + 1,
                    formatOtpAuthUri({
                        ...otp,
                        type,
                        digits: type === "steam" ? 5 : 6,
                        ...(type === "hotp" ? { counter: 1 } : {}),
                    }),
                ),
            ),
        },
        { diff: [] },
    ]);
    const decoded = await decodeDiff(
        await pageEnteDiff(fetchPage),
        ({ encrypted }) => Promise.resolve(encrypted?.encryptedData ?? null),
    );
    expect(decoded.counts).toEqual({
        pulled: 3,
        shown: 3,
        trash: 0,
        failed: 0,
        removed: 0,
    });
    expect(
        decoded.live.map((record) =>
            "uri" in record ? new URL(record.uri).host : "",
        ),
    ).toEqual(["totp", "hotp", "steam"]);
});
