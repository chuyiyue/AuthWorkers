import type { Code } from "@/services/code";
import { codeFromURIString } from "@/services/code";
import type {
    VaultEntryFields,
    VaultEntryInput,
    VaultEntryType,
} from "./ui-session";
import type { VaultEntry, VaultOtp } from "./types";

/**
 * Translation-free helpers shared by the vault screens: what a secret looks
 * like, how an `otpauth://` URI becomes fields, and how an entry becomes the
 * `Code` the existing card renderer already knows how to draw.
 *
 * Nothing here emits user-facing strings. A caller turns a `VaultParseFailure`
 * into copy, because this module must stay usable from tests and from the form
 * without dragging i18next in.
 */

/** RFC 4648 base32, the only encoding otpauth secrets use in practice. */
const base32Pattern = /^[A-Z2-7]+=*$/;

/** Steam's alphabet, which some exports ship instead of base32. */
const steamAlphabetPattern = /^[23456789BCDFGHJKMNPQRTVWXY]+$/;

export interface VaultSecretCheck {
    /** Secret with spaces and padding removed, upper-cased, ready to store. */
    secret: string;
    valid: boolean;
}

/**
 * Normalizes a pasted secret the way every authenticator does: people paste it
 * in groups, lower case, with padding, or with the trailing `=` of a padded
 * base32 block.
 */
export const normalizeSecret = (raw: string): VaultSecretCheck => {
    const secret = raw.replace(/\s+/g, "").replace(/=+$/, "").toUpperCase();
    const isBase32 =
        secret.length >= 8 &&
        secret.length % 8 != 1 &&
        base32Pattern.test(secret);
    // Steam entries are exported as 5-character codes with their own alphabet;
    // accept them so a Steam URI pasted here imports instead of failing.
    const isSteam = secret.length >= 5 && steamAlphabetPattern.test(secret);
    return { secret, valid: isBase32 || isSteam };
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

const param = (url: URL, name: string) => url.searchParams.get(name)?.trim();

/**
 * Reads an `otpauth://` URI into entry fields. Browsers disagree about where a
 * non-http scheme puts its host (`new URL` puts "totp" in `host` in Chromium but
 * the existing `codeFromURIString` handles both shapes), so the type is read
 * from that helper's own parsing via a throwaway `Code` rather than re-deriving
 * it here.
 */
export const parseOtpAuthURI = (raw: string): VaultParseResult => {
    const text = raw.trim();
    if (!text) return { ok: false, failure: "empty" };
    if (!/^otpauth:\/\//i.test(text))
        return { ok: false, failure: "not_otpauth" };

    let code: Code;
    try {
        code = codeFromURIString("parse", text);
    } catch {
        return { ok: false, failure: "malformed" };
    }

    const type: VaultEntryType | undefined =
        code.type == "totp" || code.type == "hotp" ? code.type : undefined;
    if (!type) return { ok: false, failure: "invalid_type" };

    const secret = normalizeSecret(code.secret);
    if (!code.secret) return { ok: false, failure: "missing_secret" };
    if (!secret.valid) return { ok: false, failure: "invalid_secret" };

    const url = new URL(
        text.includes("#") ? text.replaceAll("#", "%23") : text,
    );

    const digits = Number(param(url, "digits") ?? code.length);
    if (!Number.isInteger(digits) || digits < 4 || digits > 10)
        return { ok: false, failure: "invalid_digits" };

    const period = Number(param(url, "period") ?? code.period);
    if (
        type == "totp" &&
        (!Number.isInteger(period) || period < 5 || period > 600)
    )
        return { ok: false, failure: "invalid_period" };

    const rawCounter = param(url, "counter");
    const counter = rawCounter === undefined ? undefined : Number(rawCounter);
    if (type == "hotp") {
        if (counter === undefined || !Number.isInteger(counter) || counter < 0)
            return { ok: false, failure: "invalid_counter" };
    }

    const algorithm = code.algorithm.toUpperCase();
    const tagParam = param(url, "tags") ?? "";

    return {
        ok: true,
        secret: secret.secret,
        fields: {
            issuer: code.issuer.trim(),
            account: (code.account ?? "").trim(),
            type,
            digits,
            algorithm:
                algorithm == "SHA256" || algorithm == "SHA512"
                    ? algorithm
                    : "SHA1",
            period: type == "totp" ? period : 30,
            ...(type == "hotp" && counter !== undefined ? { counter } : {}),
            tags: tagParam
                ? tagParam
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter((tag) => !!tag)
                : [],
            note: param(url, "note") ?? "",
            pinned: param(url, "pinned") == "1",
        },
    };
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
