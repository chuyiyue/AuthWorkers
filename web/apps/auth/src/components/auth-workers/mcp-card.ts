/**
 * The credential card's two lines of fact: which sources it may read, and when
 * it was last used.
 *
 * Names come from the admin API. A bound Ente account's email is not a name:
 * an email, a blank, or the source id itself is drawn as the default
 * ("保险库" / "Ente Auth"), never as the address. Scope is one short line per
 * source: "保险库 · 全部", or "保险库 · work" when the grant is a tag list.
 */

export interface CardSource {
    sourceId: string;
    name: string;
    type: "kv" | "ente";
}

export interface CardGrant {
    sourceId: string;
    mode: "all" | "tags";
    tags?: string[];
    includeUntagged?: boolean;
}

export interface SourceNameCopy {
    vault: string;
    ente: string;
}

export interface GrantCopy extends SourceNameCopy {
    all: string;
    untagged: string;
    none: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const looksLikeEmail = (value: string): boolean =>
    EMAIL.test(value.trim());

/** The name a card or the grant editor shows for one source. */
export const displaySourceName = (
    source: CardSource,
    copy: SourceNameCopy,
): string => {
    const name = source.name.trim();
    const vault = source.type === "kv" || source.sourceId === "kv";
    const missing =
        !name || looksLikeEmail(name) || name === source.sourceId;
    if (vault) return missing || name === "Vault" ? copy.vault : name;
    return missing || name === "Ente Auth" ? copy.ente : name;
};

/**
 * One line per grant. The same source is listed once. "All codes" is the short
 * "全部", and a tag grant is the tag names, not a second copy of that phrase.
 */
export const grantLines = (
    grants: CardGrant[],
    sources: CardSource[],
    copy: GrantCopy,
): string[] => {
    if (!grants.length) return [copy.none];
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const grant of grants) {
        if (seen.has(grant.sourceId)) continue;
        seen.add(grant.sourceId);
        const source = sources.find(
            (item) => item.sourceId === grant.sourceId,
        );
        const name = source
            ? displaySourceName(source, copy)
            : grant.sourceId === "kv"
              ? copy.vault
              : copy.ente;
        if (grant.mode === "all") {
            lines.push(`${name} · ${copy.all}`);
            continue;
        }
        const tags = [
            ...new Set(
                (grant.tags ?? [])
                    .map((tag) => tag.trim())
                    .filter((tag) => tag.length > 0),
            ),
        ];
        if (tags.length) lines.push(`${name} · ${tags.join(", ")}`);
        else if (grant.includeUntagged)
            lines.push(`${name} · ${copy.untagged}`);
        else lines.push(name);
    }
    return lines;
};
