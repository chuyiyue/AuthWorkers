import type { Code } from "@/services/code";
import { normalizeSecret as normalizeCoreSecret, parseOtpAuthUri } from "./otp";
import type { VaultEntry, VaultOtp } from "./types";
import type { VaultEntryFields, VaultEntryInput } from "./ui-session";

/**
 * Translation-free helpers shared by the vault screens: what a secret looks
 * like, how an `otpauth://` URI becomes fields, and how an entry becomes the
 * `Code` the existing card renderer already knows how to draw.
 *
 * Nothing here emits user-facing strings. A caller turns a `VaultParseFailure`
 * into copy, because this module must stay usable from tests and from the form
 * without dragging i18next in.
 */

export const normalizeSecret = (input: string) => {
    try {
        return { secret: normalizeCoreSecret(input), valid: true };
    } catch {
        return { secret: input, valid: false };
    }
};

export const defaultVaultEntryFields = (): VaultEntryFields => ({
    issuer: "",
    account: "",
    type: "totp",
    digits: 6,
    algorithm: "SHA1",
    period: 30,
    tags: [],
    note: "",
    pinned: false,
});

export type VaultParseFailure =
    | "empty"
    | "not_otpauth"
    | "missing_secret"
    | "invalid_secret"
    | "invalid_type"
    | "invalid_digits"
    | "invalid_period"
    | "invalid_counter"
    | "malformed";

export type VaultParseResult =
    | { ok: true; fields: VaultEntryFields; secret: string }
    | { ok: false; failure: VaultParseFailure };

export const parseOtpAuthURI = (raw: string): VaultParseResult => {
    const text = raw.trim();
    if (!text) return { ok: false, failure: "empty" };
    if (!/^otpauth:\/\//i.test(text))
        return { ok: false, failure: "not_otpauth" };
    try {
        const { secret, tags = [], note = "", ...otp } = parseOtpAuthUri(text);
        return { ok: true, fields: { ...otp, tags, note }, secret };
    } catch {
        return { ok: false, failure: "malformed" };
    }
};

/**
 * Fields an entry as the `Code` the code card renders. The vault keeps its own
 * document shape; this is the only place the two meet, so the card does not
 * have to know about the vault and vice versa.
 */
export const codeFromVaultEntry = (entry: VaultEntry): Code => ({
    id: entry.id,
    type: entry.type,
    issuer: entry.issuer,
    account: entry.account,
    length: entry.digits,
    period: entry.period,
    algorithm: entry.algorithm.toLowerCase() as Code["algorithm"],
    ...(entry.type == "hotp" ? { counter: entry.counter ?? 0 } : {}),
    secret: entry.secret,
    codeDisplay: {
        pinned: entry.pinned,
        ...(entry.note ? { note: entry.note } : {}),
        ...(entry.tags?.length ? { tags: entry.tags } : {}),
    },
    uriString: "",
});

/**
 * Two entries are the same account when type, issuer and account match, which
 * is the same pair a user reads off the card. Secrets are not compared: adding
 * the same account again with a rotated secret is still the mistake worth
 * interrupting.
 */
export const isSameAccount = (
    a: Pick<VaultEntryFields, "type" | "issuer" | "account">,
    b: Pick<VaultEntryFields, "type" | "issuer" | "account">,
) =>
    a.type == b.type &&
    a.issuer.trim().toLowerCase() == b.issuer.trim().toLowerCase() &&
    a.account.trim().toLowerCase() == b.account.trim().toLowerCase();

export const entryMatchesQuery = (entry: VaultOtp, query: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
        entry.issuer.toLowerCase().includes(q) ||
        entry.account.toLowerCase().includes(q) ||
        entry.tags?.some((tag) => tag.toLowerCase().includes(q))
    );
};

/**
 * Pinned entries first, then the order the Worker returned. The comparison is
 * explicit rather than numeric so equal pins keep their relative order without
 * relying on the engine's sort stability.
 */
export const sortVaultEntries = (entries: VaultEntry[]): VaultEntry[] =>
    entries
        .map((entry, index) => ({ entry, index }))
        .sort(
            (a, b) =>
                Number(b.entry.pinned) - Number(a.entry.pinned) ||
                a.index - b.index,
        )
        .map(({ entry }) => entry);

export const allTags = (entries: VaultEntry[]): string[] =>
    [...new Set(entries.flatMap((entry) => entry.tags ?? []))].sort((a, b) =>
        a.localeCompare(b),
    );

/** Strips what a pasted field should not keep, without trimming inner spaces. */
export const trimEntryFields = <T extends VaultEntryFields>(fields: T): T => ({
    ...fields,
    issuer: fields.issuer.trim(),
    account: fields.account.trim(),
    note: fields.note.trim(),
    tags: [...new Set(fields.tags.map((tag) => tag.trim()).filter((t) => !!t))],
});

/** The payload the Worker stores; the id and timestamps stay server-side. */
export const entryInputFrom = (
    fields: VaultEntryFields,
    secret: string,
): VaultEntryInput => ({ ...trimEntryFields(fields), secret });
