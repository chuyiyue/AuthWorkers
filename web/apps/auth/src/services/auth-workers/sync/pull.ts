import type { EnteRecord } from "./engine";
import { decode } from "./engine";

/**
 * What one Ente read produced, counted rather than guessed.
 *
 * `pulled` is every entity the diff named, live or deleted, so it always equals
 * `shown + trash + failed` plus the permanently deleted ones the server has no
 * live row for any more (`removed`). The four numbers the sync screen reports
 * are `pulled`, `shown`, `trash` and `failed`; keeping the identity here means a
 * silently dropped entity breaks a test instead of disappearing.
 */
export interface PullCounts {
    /** Entities returned by the complete diff, live and tombstoned. */
    pulled: number;
    /** Live, decrypted and parseable, so they reach the list. */
    shown: number;
    /** Live and parseable, but flagged trashed upstream. */
    trash: number;
    /** Live rows whose ciphertext or payload could not be used. */
    failed: number;
    /** Tombstones the server already deleted; they have no live row. */
    removed: number;
}

export const emptyPullCounts = (): PullCounts => ({
    pulled: 0,
    shown: 0,
    trash: 0,
    failed: 0,
    removed: 0,
});

export const sumPullCounts = (parts: readonly PullCounts[]): PullCounts =>
    parts.reduce(
        (total, part) => ({
            pulled: total.pulled + part.pulled,
            shown: total.shown + part.shown,
            trash: total.trash + part.trash,
            failed: total.failed + part.failed,
            removed: total.removed + part.removed,
        }),
        emptyPullCounts(),
    );

/**
 * One entity as the diff returned it, before decryption.
 *
 * The transport fills `encrypted`; `decodeDiff` fills `data` by decrypting it.
 * Keeping both on one shape lets the pagination reader stay transport-agnostic
 * while the counters still distinguish "never arrived" from "arrived broken".
 */
export interface RawEnteEntity {
    id: string;
    /** Epoch microseconds; the diff cursor and version are both this value. */
    updatedAt: number;
    createdAt?: number | undefined;
    /** Decrypted `otpauth://` payload, or null when decryption failed. */
    data: string | null;
    /** Ciphertext and header, absent for a row with no usable payload. */
    encrypted?: { encryptedData: string; header: string | null };
}

export interface RawEnteDiff {
    entities: RawEnteEntity[];
    tombstones: { id: string; updatedAt: number }[];
}

export interface DecodedPull {
    records: EnteRecord[];
    live: Extract<EnteRecord, { uri: string }>[];
    counts: PullCounts;
    /** Why bytes were dropped, by entity ID, so a failure can be named. */
    failures: { id: string; reason: "decrypt" | "decode" }[];
}

/**
 * Turn one complete diff into records and counts.
 *
 * The rules are the ones the brief asks to have covered: a trashed entity is
 * still shown as trashed (not filtered away), a tombstone is counted as removed
 * (the server no longer has a row to edit), and a row that fails to decrypt or
 * parse is counted as failed instead of vanishing.
 *
 * `decrypt` is injected so the same counting runs against a real session and
 * against synthetic fixtures with no network and no credentials.
 */
export async function decodeDiff(
    diff: RawEnteDiff,
    decrypt: (entity: RawEnteEntity) => Promise<string | null> = (entity) =>
        Promise.resolve(entity.data),
): Promise<DecodedPull> {
    const counts = emptyPullCounts();
    const records: EnteRecord[] = [];
    const live: Extract<EnteRecord, { uri: string }>[] = [];
    const failures: DecodedPull["failures"] = [];
    const decrypted = await Promise.all(
        diff.entities.map((entity) => decrypt(entity).catch(() => null)),
    );
    for (const [index, entity] of diff.entities.entries()) {
        counts.pulled++;
        const data = decrypted[index] ?? null;
        if (data === null) {
            counts.failed++;
            failures.push({ id: entity.id, reason: "decrypt" });
            continue;
        }
        const record = {
            id: entity.id,
            version: entity.updatedAt,
            uri: data,
            ...(entity.createdAt !== undefined && {
                createdAt: entity.createdAt,
            }),
        };
        let trashed: boolean;
        try {
            trashed = decode(record).trashed;
        } catch {
            counts.failed++;
            failures.push({ id: entity.id, reason: "decode" });
            continue;
        }
        records.push(record);
        live.push(record);
        if (trashed) counts.trash++;
        else counts.shown++;
    }
    for (const tombstone of diff.tombstones) {
        counts.pulled++;
        counts.removed++;
        records.push({
            id: tombstone.id,
            version: tombstone.updatedAt,
            deleted: true,
        });
    }
    return { records, live, counts, failures };
}
