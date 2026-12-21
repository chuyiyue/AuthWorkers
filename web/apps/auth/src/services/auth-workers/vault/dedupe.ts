import type { VaultEntry } from "./types";

/**
 * Two entries are the same code when everything that would produce the same
 * one-time password matches: issuer, account, secret, and the parameters the
 * code is computed from.
 *
 * Trash state, pinning, tags, notes and which source they came from are
 * deliberately not part of the key. A trashed copy and a live copy still
 * describe the same secret, and the list decides what to do with that; a
 * different secret, period, digit count or algorithm is a different code and
 * must stay separate.
 */
export function sameCode(a: VaultEntry, b: VaultEntry) {
    return (
        normalize(a.issuer) === normalize(b.issuer) &&
        normalize(a.account) === normalize(b.account) &&
        a.secret === b.secret &&
        a.type === b.type &&
        a.algorithm === b.algorithm &&
        a.period === b.period &&
        a.digits === b.digits
    );
}

const normalize = (value: string) => value.trim().toLocaleLowerCase();

export interface DisplayGroup {
    /** The entry the card renders and edits: the first by input order. */
    entry: VaultEntry;
    /** Every entry in this group, in input order, including `entry`. */
    entries: VaultEntry[];
    /** Source IDs that contributed a duplicate, in input order, deduplicated. */
    sourceIds: string[];
    /** True when more than one entry describes this code. */
    duplicate: boolean;
}

/**
 * Collapse the visible list to one card per distinct code.
 *
 * This is a display rule only. Each entry keeps its own row, revision and
 * source, so editing or deleting a card acts on exactly one source entry and
 * the other copies are untouched. Storage stays partitioned by source.
 *
 * The order of the input decides the representative, so pinning and sorting
 * keep working: pass the already-sorted list and the first entry of a group is
 * the one the user would have seen first.
 */
export function groupDuplicateCodes(entries: VaultEntry[]): DisplayGroup[] {
    const groups: DisplayGroup[] = [];
    for (const entry of entries) {
        const existing = groups.find((group) => sameCode(group.entry, entry));
        if (!existing) {
            groups.push({
                entry,
                entries: [entry],
                sourceIds: [entry.sourceId],
                duplicate: false,
            });
            continue;
        }
        existing.entries.push(entry);
        existing.duplicate = true;
        if (!existing.sourceIds.includes(entry.sourceId))
            existing.sourceIds.push(entry.sourceId);
    }
    return groups;
}
