import { EnteReadError } from "./failure";
import type { RawEnteDiff, RawEnteEntity } from "./pull";

/** First page size, matching the upstream Web Auth client. */
export const DIFF_PAGE_SIZE = 2500;
/** Upper bound a page may grow to when one timestamp bucket is too big. */
export const DIFF_MAX_PAGE_SIZE = 5000;
/** Stops a server that never returns a short page from looping forever. */
export const DIFF_MAX_PAGES = 1000;

export interface DiffChange {
    id: string;
    encryptedData: string | null;
    header: string | null;
    updatedAt: number;
    createdAt?: number | null | undefined;
    isDeleted: boolean;
}

export interface DiffPage {
    diff: DiffChange[];
    /** Server clock in epoch microseconds, when the response carries it. */
    timestamp?: number | undefined;
}

export interface DiffReadResult extends RawEnteDiff {
    pages: number;
    /** Every cursor the read used, in order, for tests and diagnostics. */
    cursors: { sinceTime: number; limit: number }[];
}

/**
 * Page `GET /authenticator/entity/diff` to exhaustion.
 *
 * The endpoint is paginated by `sinceTime` (epoch microseconds, exclusive) and
 * returns changes in ascending `updatedAt` order. Three things bite:
 *
 * - a page is not the whole account, so a single unpaged call silently shows
 *   only a slice of the codes. The loop keeps reading until the server answers
 *   an empty page;
 * - the cursor advances to the last `updatedAt` seen, and the page size follows
 *   the size the server actually answered with, so the tail is read exactly
 *   once. An unchanged cursor with a full page means one timestamp bucket is
 *   larger than the page: the size then grows to 5000, and if even that page
 *   cannot move the read fails with `cursor` rather than looping forever or
 *   silently dropping rows.
 *
 * Within one read the last change for an ID wins, and a deletion removes the
 * live row and records a tombstone, which is how the server reports a
 * delete.
 */
export async function pageEnteDiff(
    fetchPage: (sinceTime: number, limit: number) => Promise<DiffPage>,
    maxPages = DIFF_MAX_PAGES,
): Promise<DiffReadResult> {
    const live = new Map<string, RawEnteEntity>();
    const deleted = new Map<string, number>();
    const cursors: DiffReadResult["cursors"] = [];
    let sinceTime = 0;
    let limit = DIFF_PAGE_SIZE;
    for (;;) {
        if (cursors.length >= maxPages)
            throw new EnteReadError({ kind: "cursor" });
        cursors.push({ sinceTime, limit });
        const page = await fetchPage(sinceTime, limit);
        const rows = page.diff;
        if (rows.length === 0) return finish();
        let boundary = sinceTime;
        for (const change of rows) {
            boundary = Math.max(boundary, change.updatedAt);
            if (change.isDeleted) {
                live.delete(change.id);
                deleted.set(change.id, change.updatedAt);
            } else {
                deleted.delete(change.id);
                live.set(change.id, {
                    id: change.id,
                    updatedAt: change.updatedAt,
                    ...(change.createdAt != null && {
                        createdAt: change.createdAt,
                    }),
                    data: null,
                    ...(change.encryptedData !== null && {
                        encrypted: {
                            encryptedData: change.encryptedData,
                            header: change.header,
                        },
                    }),
                });
            }
        }
        // The page size follows the size the server actually answered with, but
        // only once the cursor has advanced: narrowing it first would let a
        // bucket that filled the previous, wider page look like a complete read.
        if (boundary > sinceTime) {
            sinceTime = boundary;
            if (rows.length < limit) limit = rows.length;
        } else if (limit < DIFF_MAX_PAGE_SIZE) {
            // One timestamp bucket fills the page: widen it rather than stall,
            // and fail with a named error if even the widest page cannot move.
            limit = DIFF_MAX_PAGE_SIZE;
        } else {
            throw new EnteReadError({ kind: "cursor" });
        }
    }

    function finish(): DiffReadResult {
        return {
            entities: [...live.values()],
            tombstones: [...deleted].map(([id, updatedAt]) => ({
                id,
                updatedAt,
            })),
            pages: cursors.length,
            cursors,
        };
    }
}
