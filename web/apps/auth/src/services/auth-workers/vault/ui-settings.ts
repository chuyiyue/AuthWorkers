import { webDavCollectionUrl, type WebDavTarget } from "../export/webdav";
import { openXChaCha, sealXChaCha } from "ente-base/crypto/xchacha";
import type { CipherBox } from "./types";

/**
 * UI preferences, kept in the vault like the codes are.
 *
 * The point of this project is that nothing important lives on one machine: sign
 * in on another device and the vault comes with you. Preferences follow the same
 * rule. They are JSON, sealed with the vault key, and stored next to the codes
 * (`vault:meta.settings`), so the Worker only ever sees a cipher box and a
 * revision, and a fresh browser reads them back after unlocking.
 *
 * Only the operation name and the revision are plaintext: the Worker needs both
 * to store the box and to reject a stale write.
 */
export interface UiSettings {
    webDav?: WebDavSettings;
    /** Locale the user picked, e.g. `zh-CN`. Absent means "follow the browser". */
    locale?: string;
    /**
     * How the code list draws its entries: `grid` or `large`. Absent means
     * `grid`, which is what the list looked like before the choice existed.
     */
    cardLayout?: CardLayout;
    /** Name this app shows for a source, keyed by that source's id. */
    sourceLabels?: Record<string, { name?: string; note?: string }>;
    /**
     * Logo shown for a source, keyed by that source's id: one of the eight
     * bundled project marks (`source-icons.ts`), or absent for the built-in one.
     */
    sourceIcons?: Record<string, string>;
    /** When the last settings write happened, for debugging and screenshots. */
    updatedAt?: number;
}

export interface WebDavResult {
    at: number;
    ok: boolean;
}

export interface WebDavSettings extends WebDavTarget {
    upload?: WebDavResult;
    download?: WebDavResult;
}

const normalizeWebDavResult = (raw: unknown): WebDavResult | undefined => {
    if (typeof raw !== "object" || raw === null) return;
    const { at, ok } = raw as Partial<WebDavResult>;
    if (
        typeof at === "number" &&
        Number.isSafeInteger(at) &&
        at > 0 &&
        at <= 8.64e15 &&
        typeof ok === "boolean"
    ) {
        return { at, ok };
    }
    return undefined;
};

export const normalizeWebDavSettings = (
    raw: unknown,
): WebDavSettings | undefined => {
    if (typeof raw !== "object" || raw === null) return;
    const { url, username, password, upload, download } = raw as Record<
        string,
        unknown
    >;
    const cleanUrl = trimmed(url, 2048);
    const cleanUsername = trimmed(username, 256);
    const cleanPassword = trimmed(password, 1024);
    if (
        !cleanUrl ||
        !cleanUsername ||
        !cleanPassword ||
        cleanUsername.includes(":")
    )
        return;
    try {
        webDavCollectionUrl(cleanUrl);
    } catch {
        return;
    }
    return {
        url: cleanUrl,
        username: cleanUsername,
        password: cleanPassword,
        upload: normalizeWebDavResult(upload),
        download: normalizeWebDavResult(download),
    };
};

/**
 * The two ways the code list can be drawn: a multi-column grid, and the same
 * grid with bigger cards. The names travel inside the sealed settings box, so
 * an older build reads them and drops what it does not know (see
 * `normalizeSettings`).
 */
export const cardLayouts = ["grid", "large"] as const;

export type CardLayout = (typeof cardLayouts)[number];

/** The layout a list with no stored choice is drawn in. */
export const defaultCardLayout: CardLayout = "grid";

export const isCardLayout = (value: unknown): value is CardLayout =>
    typeof value === "string" &&
    (cardLayouts as readonly string[]).includes(value);

/**
 * The one name that used to be a layout and no longer is. A record written by
 * the round that offered it still says `list`, and reading it as an unknown
 * value would drop the field — the list would then draw the grid anyway, but
 * the choice would look lost. It is read as `grid` here instead, and the next
 * save writes `grid` back, so no migration is needed.
 */
const retiredCardLayouts: Record<string, CardLayout> = { list: "grid" };

const normalizeCardLayout = (value: unknown): CardLayout | undefined =>
    isCardLayout(value)
        ? value
        : typeof value === "string"
          ? retiredCardLayouts[value]
          : undefined;

const aad = (vaultId: string) =>
    JSON.stringify(["auth-workers:ui-settings", vaultId, 1]);

/** Field caps; the wire limit is 24 KB and the box grows with the payload. */
const limits = {
    locale: 32,
    name: 100,
    note: 1000,
    labels: 32,
    /** `onme-default` is the longest bundled logo id. */
    icon: 32,
} as const;

const trimmed = (value: unknown, max: number): string | undefined =>
    typeof value === "string" && value.length <= max ? value : undefined;

/**
 * Drop anything this build does not understand instead of throwing: settings
 * travel between versions, and an unknown key must not brick the unlock.
 */
export function normalizeSettings(raw: unknown): UiSettings {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
        return {};
    const { locale, cardLayout, sourceLabels, sourceIcons, updatedAt, webDav } =
        raw as Record<string, unknown>;
    const settings: UiSettings = {};
    const target = normalizeWebDavSettings(webDav);
    if (target) settings.webDav = target;
    const picked = trimmed(locale, limits.locale);
    if (picked) settings.locale = picked;
    const layout = normalizeCardLayout(cardLayout);
    if (layout) settings.cardLayout = layout;
    if (
        typeof sourceLabels === "object" &&
        sourceLabels !== null &&
        !Array.isArray(sourceLabels)
    ) {
        const labels: NonNullable<UiSettings["sourceLabels"]> = {};
        for (const [id, entry] of Object.entries(sourceLabels).slice(
            0,
            limits.labels,
        )) {
            if (typeof entry !== "object" || entry === null) continue;
            const { name, note } = entry as Record<string, unknown>;
            const label: { name?: string; note?: string } = {};
            const cleanName = trimmed(name, limits.name);
            const cleanNote = trimmed(note, limits.note);
            if (cleanName !== undefined) label.name = cleanName;
            if (cleanNote !== undefined) label.note = cleanNote;
            labels[id] = label;
        }
        settings.sourceLabels = labels;
    }
    if (
        typeof sourceIcons === "object" &&
        sourceIcons !== null &&
        !Array.isArray(sourceIcons)
    ) {
        const icons: NonNullable<UiSettings["sourceIcons"]> = {};
        for (const [id, entry] of Object.entries(sourceIcons).slice(
            0,
            limits.labels,
        )) {
            const clean = trimmed(entry, limits.icon);
            // An id this build does not know about is dropped, the same way
            // unknown top-level fields are: the record is read by every version.
            if (clean) icons[id] = clean;
        }
        settings.sourceIcons = icons;
    }
    if (typeof updatedAt === "number" && Number.isSafeInteger(updatedAt))
        settings.updatedAt = updatedAt;
    return settings;
}

export async function encryptSettings(
    settings: UiSettings,
    vaultId: string,
    key: Uint8Array,
): Promise<CipherBox> {
    const bytes = new TextEncoder().encode(JSON.stringify(settings));
    try {
        return await sealXChaCha(bytes, aad(vaultId), key);
    } finally {
        bytes.fill(0);
    }
}

export async function decryptSettings(
    box: CipherBox,
    vaultId: string,
    key: Uint8Array,
): Promise<UiSettings> {
    const bytes = await openXChaCha(box, aad(vaultId), key);
    try {
        return normalizeSettings(
            JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
        );
    } finally {
        bytes.fill(0);
    }
}

/** Fetch and decrypt the record, tolerating a vault that never wrote one. */
export const readSettings = async (
    fetchBox: () => Promise<{ box: CipherBox | null; revision: number }>,
    vaultId: string,
    key: Uint8Array,
): Promise<{ settings: UiSettings; revision: number }> => {
    const { box, revision } = await fetchBox();
    if (!box) return { settings: {}, revision };
    return { settings: await decryptSettings(box, vaultId, key), revision };
};
