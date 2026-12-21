import { LOCAL_SOURCE_ID, type VaultEntry, type VaultProvider } from "./types";

/**
 * The sources an entry can actually be synced to.
 *
 * Three rules, all of them there to keep the relation graph a tree:
 *
 * - the entry's own source is never offered. An Ente-imported entry cannot be
 *   synced back to the account it came from, and a KV entry cannot be synced to
 *   KV;
 * - a display-only source is never offered: it refuses entry writes by design,
 *   so offering it would only produce a failure;
 * - a disconnected source is never offered.
 *
 * A copy of another entry has no targets at all: forwarding would let a copy
 * point at a copy, which is the nesting the multi-select must not create.
 */
export function syncTargetsFor(
    entry: Pick<
        VaultEntry,
        "sourceId" | "syncSourceEntry" | "syncCopyOf" | "displayOnly"
    >,
    providers: VaultProvider[],
): VaultProvider[] {
    if (entry.syncSourceEntry || entry.syncCopyOf) return [];
    return providers.filter(
        (provider) =>
            provider.id !== entry.sourceId &&
            !provider.disconnected &&
            (provider.id === LOCAL_SOURCE_ID || provider.mode !== "display"),
    );
}

/** Why the destination picker is not offered for this entry, if it is not. */
export function destinationsBlockedReason(
    entry: Pick<VaultEntry, "syncSourceEntry" | "syncCopyOf">,
) {
    if (entry.syncCopyOf) return "copy" as const;
    if (entry.syncSourceEntry) return "synced-copy" as const;
    return undefined;
}
