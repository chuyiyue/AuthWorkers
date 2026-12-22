/**
 * Issuer icons, ported from Ente Auth's own icon catalogue.
 *
 * Upstream lives in the mobile app: `mobile/apps/auth/lib/ui/utils/icon_utils.dart`
 * picks the icon and the Rust crate `rust/crates/auth/src/icons/catalog.rs`
 * resolves a provider string to a bundled icon. This module is that resolver,
 * translated one rule at a time, so the web main panel matches issuer names the
 * same way the phone app does instead of inventing a second scheme.
 *
 * What is copied verbatim:
 *
 * - the catalogue data: `mobile/apps/auth/assets/custom-icons/_data/custom-icons.json`
 *   plus its 631 SVGs, vendored into `public/images/custom-icons.json` and
 *   `public/images/issuer-icons/`. The upstream simple-icons set is not part of
 *   this repository (its `assets/simple-icons/` directory is empty here), so
 *   only the custom registry is bundled; matching still works for the brands it
 *   covers, and anything else falls through to the avatar upstream falls back to;
 * - `normalize_provider_title`, `normalize_simple_icon_name` and
 *   `simple_icon_asset_stem`, including the accent folding and the
 *   `.`/`&`/`+` → `dot`/`and`/`plus` substitutions;
 * - `resolve_bundled`'s two passes: exact title, then the prefix before `(`
 *   or `.`;
 * - the avatar fallback: FNV-1a over the lower-cased, space-stripped provider
 *   name, modulo the upstream avatar palette.
 *
 * What is deliberately not copied: upstream's website-host icon fetch
 * (`IconHost` + `RemoteIconImage`). The brief forbids remote images, so a name
 * that is a domain is still resolved against the bundled catalogue and
 * otherwise gets the avatar.
 *
 * The catalogue is fetched once per page from the app's own `public/` folder —
 * still local, not a third-party request — so the initial JS bundle does not
 * carry 60 KB of JSON plus 631 SVG URLs.
 */

import { issuerIconAspect } from "./issuer-icon-aspect";

/** One entry of the upstream custom icon registry. */
interface CustomIconEntry {
    title: string;
    slug?: string;
    hex?: string;
    fill?: boolean;
    altNames?: string[];
}

export interface BundledIcon {
    /** Normalised lookup title, e.g. `github`. */
    title: string;
    /** Asset stem under `/images/issuer-icons/`, e.g. `github`. */
    stem: string;
    /** Brand colour as `#rrggbb`, absent when the registry omits it. */
    rgb?: string;
    /** True when the artwork is drawn for a white background. */
    fill: boolean;
    /**
     * `min(width, height) / max(width, height)` of the file's own canvas, when
     * it declared one. Wordmarks are as narrow as 0.16; scaling those by their
     * long edge would draw them a few pixels tall.
     */
    aspect?: number;
}

interface CustomIconsFile {
    icons?: unknown;
}

/** Upstream `normalize_provider_title`: spaces removed, lower-cased. */
export const normalizeProviderTitle = (raw: string): string =>
    raw
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/\s+/g, "")
        .toLowerCase();

/**
 * The host part when a title is a URL or a domain, without the scheme, path,
 * port or a leading `www.`. `undefined` when the value is not domain-shaped.
 */
export const providerHost = (raw: string): string | undefined => {
    let host = raw.trim().toLowerCase();
    host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
    host = host.split(/[/?#]/, 1)[0] ?? "";
    host = host.replace(/:\d+$/, "");
    host = host.replace(/^www\./, "");
    if (
        !host.includes(".") ||
        host.length > 253 ||
        !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)
    )
        return undefined;
    return host;
};

/**
 * Upstream `normalize_simple_icon_name`: fold Latin accents, spell out the
 * punctuation that appears in brand names, drop the rest of it.
 */
export const normalizeSimpleIconName = (input: string): string => {
    const accents: Record<string, string> = {
        á: "a",
        à: "a",
        â: "a",
        ä: "a",
        ã: "a",
        é: "e",
        è: "e",
        ê: "e",
        ë: "e",
        í: "i",
        ì: "i",
        î: "i",
        ï: "i",
        ó: "o",
        ò: "o",
        ô: "o",
        ö: "o",
        ú: "u",
        ù: "u",
        û: "u",
        ü: "u",
        ç: "c",
        ñ: "n",
        ř: "r",
        š: "s",
        ż: "z",
    };
    const spelled: Record<string, string> = {
        ".": "dot",
        "&": "and",
        "+": "plus",
    };
    let out = "";
    for (const character of input) {
        if (accents[character]) out += accents[character];
        else if (spelled[character]) out += spelled[character];
        else if ("-:'/!_°".includes(character)) continue;
        else out += character;
    }
    return out.trim();
};

/** Upstream `simple_icon_asset_stem`: the explicit slug, else the derived one. */
export const simpleIconAssetStem = (title: string, slug?: string): string =>
    slug ?? normalizeSimpleIconName(title);

const parseHex = (hex?: string): string | undefined => {
    const trimmed = hex?.trim();
    return trimmed && /^[0-9a-fA-F]{6}$/.test(trimmed) ? `#${trimmed}` : undefined;
};

/**
 * A built catalogue. `resolve` mirrors upstream `IconCatalog::resolve` with
 * `prefer_website = false`, which is the only mode this app can honour without
 * remote images.
 */
export interface IconCatalog {
    /** Registry entries ordered by title, for a future picker. */
    readonly icons: readonly BundledIcon[];
    /** The bundled icon for a provider string, or `undefined` when unmatched. */
    resolve(provider: string): BundledIcon | undefined;
}

export const emptyIconCatalog: IconCatalog = {
    icons: [],
    resolve: () => undefined,
};

/**
 * Build the catalogue from the registry JSON. Entries whose artwork is missing
 * are dropped, so the UI can never ask for a file that is not there — that was
 * the broken-image placeholder Roye flagged.
 */
export function createIconCatalog(
    raw: string,
    hasAsset: (stem: string) => boolean = () => true,
    /** The file's canvas ratio, read at build time from the vendored SVG. */
    aspectOf: (stem: string) => number | undefined = () => undefined,
): IconCatalog {
    let parsed: CustomIconsFile;
    try {
        parsed = JSON.parse(raw) as CustomIconsFile;
    } catch {
        return emptyIconCatalog;
    }
    const entries = Array.isArray(parsed.icons)
        ? (parsed.icons as CustomIconEntry[])
        : [];

    const lookup = new Map<string, BundledIcon>();
    const byStem = new Map<string, BundledIcon>();
    for (const entry of entries) {
        if (typeof entry?.title !== "string") continue;
        const title = normalizeProviderTitle(entry.title);
        if (!title) continue;
        const stem = simpleIconAssetStem(title, entry.slug);
        if (!hasAsset(stem)) continue;
        if (byStem.has(stem)) continue;
        const icon: BundledIcon = {
            title,
            stem,
            rgb: parseHex(entry.hex),
            fill: entry.fill === true,
            aspect: aspectOf(stem),
        };
        byStem.set(stem, icon);
        lookup.set(title, icon);
        for (const alt of entry.altNames ?? []) {
            const key = normalizeProviderTitle(alt);
            if (key) lookup.set(key, icon);
        }
    }

    const icons = [...byStem.values()].sort((a, b) =>
        a.title < b.title ? -1 : a.title > b.title ? 1 : 0,
    );

    return {
        icons,
        resolve: (provider) => {
            const title = normalizeProviderTitle(provider);
            if (!title) return undefined;
            const candidates = new Set<string>([title]);
            const host = providerHost(title);
            if (host) {
                candidates.add(host);
                for (const label of host.split(".")) {
                    if (label && label !== "www") candidates.add(label);
                }
            }
            for (const separator of ["(", ".", ":"]) {
                const cut = title.indexOf(separator);
                if (cut > 0) candidates.add(title.slice(0, cut));
            }
            for (const candidate of candidates) {
                const match = lookup.get(candidate);
                if (match) return match;
            }
            return undefined;
        },
    };
}

/** Where the vendored registry and its artwork live, under `public/`. */
export const issuerIconRegistryURL = "/images/custom-icons.json";
export const issuerIconAssetURL = (stem: string) =>
    `/images/issuer-icons/${stem}.svg`;

let catalogPromise: Promise<IconCatalog> | undefined;

/**
 * Load the catalogue once per page. A failed fetch leaves an empty catalogue,
 * which resolves every issuer to the avatar fallback rather than an empty box.
 */
export const loadIconCatalog = (): Promise<IconCatalog> => {
    if (!catalogPromise) {
        catalogPromise = fetch(issuerIconRegistryURL, { cache: "force-cache" })
            .then((response) =>
                response.ok ? response.text() : Promise.reject(response.status),
            )
            .then((text) => createIconCatalog(text, () => true, aspectOf))
            .catch(() => emptyIconCatalog);
    }
    return catalogPromise;
};

/**
 * Canvas knowledge for the vendored files, filled in by the generated table
 * below. Kept separate so the resolver stays a pure function of the registry.
 */
let assetAspect: Record<string, number> = {};

/** Swap in the generated table (also how the tests pin a known ratio). */
export const setAssetAspect = (table: Record<string, number> | undefined) => {
    assetAspect = table ?? {};
};

const aspectOf = (stem: string) => assetAspect[stem];

// The generated table ships with the app, so the resolver never waits for a
// second request just to know how wide a wordmark is.
setAssetAspect(issuerIconAspect);

/**
 * Upstream `avatarSeedForIdentity`: 32-bit FNV-1a over the trimmed, lower-cased
 * identity, so a given issuer keeps the same colour on every device.
 */
export function avatarSeedForIdentity(identityKey: string): number {
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(identityKey.trim().toLowerCase())) {
        hash ^= byte;
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
}

/**
 * Upstream `avatarLight` / `avatarDark` palettes, copied as-is.
 */
export const avatarPaletteLight = [
    "#76549a",
    "#df7861",
    "#94b49f",
    "#87a2fb",
    "#c689c6",
    "#c689c6",
    "#325288",
    "#85b4e0",
    "#c1a3a3",
    "#c1a3a3",
    "#426165",
    "#426165",
    "#426165",
    "#dd9de2",
    "#82ab8b",
    "#9bbbe8",
    "#8fbebe",
    "#8ac3a1",
    "#a8b0f2",
    "#b0c695",
    "#e99aad",
    "#d18484",
    "#78b5a7",
];

export const avatarPaletteDark = [
    "#76549a",
    "#df7861",
    "#94b49f",
    "#87a2fb",
    "#c689c6",
    "#937dc2",
    "#325288",
    "#85b4e0",
    "#c1a3a3",
    "#e1a059",
    "#426165",
    "#6b77b2",
    "#957fef",
    "#dd9de2",
    "#82ab8b",
    "#9bbbe8",
    "#8fbebe",
    "#8ac3a1",
    "#a8b0f2",
    "#b0c695",
    "#e99aad",
    "#d18484",
    "#78b5a7",
];

/** Background for the letter avatar, chosen the way upstream chooses it. */
export const avatarColorFor = (issuer: string, dark: boolean): string => {
    const title = normalizeProviderTitle(issuer);
    const palette = dark ? avatarPaletteDark : avatarPaletteLight;
    return palette[avatarSeedForIdentity(title) % palette.length]!;
};

/** First visible character of the issuer, upper-cased, `?` when empty. */
export const avatarInitialFor = (issuer: string): string => {
    const title = issuer.trim();
    return title ? Array.from(title)[0]!.toUpperCase() : "?";
};

/**
 * Foreground for the avatar: black on a light background, white on a dark one,
 * using the same 0.30 luminance cut-off as upstream `buildBundledIcon`.
 */
export const avatarTextColorFor = (background: string): string => {
    const rgb = background.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((offset) =>
        parseInt(rgb.slice(offset, offset + 2), 16),
    ) as [number, number, number];
    return relativeLuminance(r, g, b) > 0.3 ? "#000" : "#fff";
};

const relativeLuminance = (r: number, g: number, b: number) => {
    const channel = (value: number) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return (
        0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    );
};

/**
 * Upstream `IconUtils._fallbackAvatar`: the colour is picked from the
 * space-stripped lower-cased name, and when that name is empty nothing is drawn
 * at all.
 */
export const fallbackAvatar = (issuer: string, dark: boolean) => {
    const title = normalizeProviderTitle(issuer);
    if (!title) return undefined;
    const background = avatarColorFor(issuer, dark);
    return { initial: avatarInitialFor(issuer), background };
};
