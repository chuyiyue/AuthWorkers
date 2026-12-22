import type { VaultEntry } from "@/services/auth-workers/vault/types";

/**
 * Collapsing the same code seen through two sources into one card.
 *
 * The vault screen shows every source at once, so an entry that exists in this
 * deployment's vault and, mirrored, in an Ente account, arrives twice. Showing
 * it twice is what Roye flagged; the storage rule is the opposite — neither
 * copy may be dropped, because each is the other's backup.
 *
 * So the merge is display only, and it is keyed on the fields that make two
 * rows the same code:
 *
 * - `issuer`, compared with surrounding whitespace removed and case folded,
 *   because "GitHub" and "github " are the same brand;
 * - `account`, same normalisation;
 * - `secret`, compared exactly after upper-casing and whitespace removal — the
 *   shared key is what actually produces identical codes;
 * - `type`, `digits`, `period`, `algorithm`, which decide the code itself, so
 *   two rows with one key but different parameters are genuinely different
 *   codes and stay apart.
 *
 * Everything else (tag, note, pin, trash state, source, ids, sync bookkeeping)
 * is deliberately *not* part of the key: those are per-copy bookkeeping, and
 * including them would refuse to merge exactly the mirrored pair this exists
 * for. Entries in the trash are grouped separately from live ones.
 *
 * The merged card carries every contributing source so the icon row can show
 * them side by side, and keeps the newest entry as the one whose values the card
 * renders, with the vault's own copy preferred when both exist — the vault copy
 * is the one this app can edit.
 */

export interface EntryGroup {
    /** Stable identity for React keys: the vault copy's id when there is one. */
    key: string;
    /** Every entry that contributed; never empty. */
    entries: VaultEntry[];
    /** Source ids in display order, deduplicated. */
    sourceIds: string[];
    /**
     * The entry whose values the card shows and edits. Edits go to this entry
     * only, which is why a merged card is never silently written twice.
     */
    primary: VaultEntry;
}

const fold = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

const secretKey = (secret: string) =>
    secret.replace(/\s+/g, "").toUpperCase();

/**
 * The merge key for an entry. Exported so a screen can group without pulling in
 * the whole grouping pass, and so a test can assert the fields directly.
 */
export function displayIdentity(entry: VaultEntry): string {
    return [
        fold(entry.issuer),
        fold(entry.account),
        secretKey(entry.secret),
        entry.type,
        entry.digits,
        entry.period,
        entry.algorithm,
    ].join("\u0000");
}

const preferPrimary = (a: VaultEntry, b: VaultEntry) => {
    // The vault copy is editable here, so it wins over an Ente copy.
    if (a.sourceId !== b.sourceId) {
        if (a.sourceId === "kv") return a;
        if (b.sourceId === "kv") return b;
    }
    return a.updatedAt >= b.updatedAt ? a : b;
};

/**
 * Group entries for display. Callers pass entries from a chosen set of sources
 * and keep their own order: groups are returned in the order their first
 * member appeared, and `sortEntryGroups` applies the usual sort afterwards.
 *
 * Single-source views pass entries from one source, so nothing merges and the
 * user sees that source's full list — which is what the brief asks for when a
 * source filter is selected.
 */
export function groupEntriesForDisplay(entries: readonly VaultEntry[]): EntryGroup[] {
    const groups = new Map<string, EntryGroup>();
    for (const entry of entries) {
        const id = displayIdentity(entry);
        const existing = groups.get(id);
        if (!existing) {
            groups.set(id, {
                key: entry.sourceId === "kv" ? entry.id : `${entry.sourceId}:${entry.id}`,
                entries: [entry],
                sourceIds: [entry.sourceId],
                primary: entry,
            });
            continue;
        }
        existing.entries.push(entry);
        if (!existing.sourceIds.includes(entry.sourceId))
            existing.sourceIds.push(entry.sourceId);
        if (preferPrimary(entry, existing.primary) === entry)
            existing.primary = entry;
    }
    // The key has to be stable once the group is chosen, not just at creation:
    // a vault copy may arrive after an Ente copy and take over as primary.
    for (const group of groups.values()) {
        if (group.primary.sourceId === "kv") group.key = group.primary.id;
    }
    return [...groups.values()];
}

/** Sources a group is visible through, for the parallel icon row. */
export const groupSourceIds = (group: EntryGroup): string[] => group.sourceIds;

/**
 * Whether a card draws source marks at all.
 *
 * Only a conflict does: the merge above puts one card in front of a code that
 * two sources both hold, and the marks are what tells those apart. A card with
 * nothing to tell apart stays clean — its source is still named by the toolbar
 * filter and by the row's own edit form, so the mark on every card was noise.
 * Both counts come out of the grouping pass, so which entries merge is
 * unchanged.
 */
export const showsSourceMarks = (
    sourceIds: readonly string[] | undefined,
    sharedCount: number,
): boolean => (sourceIds?.length ?? 0) > 1 || sharedCount > 1;
