import { expect, test } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
    avatarColorFor,
    avatarInitialFor,
    avatarSeedForIdentity,
    avatarTextColorFor,
    createIconCatalog,
    fallbackAvatar,
    normalizeProviderTitle,
    normalizeSimpleIconName,
    providerHost,
    simpleIconAssetStem,
} from "../src/components/auth-workers/issuer-icons";
import { issuerIconAspect } from "../src/components/auth-workers/issuer-icon-aspect";

/**
 * The resolver is a port of `rust/crates/auth/src/icons/catalog.rs` and the
 * avatar of `mobile/packages/ente_components/lib/components/avatar_component.dart`,
 * so these cases are the upstream unit tests replayed in TypeScript.
 */

const registryPath = join(__dirname, "../public/images/custom-icons.json");
const registry = readFileSync(registryPath, "utf8");
const assetExists = (stem: string) =>
    existsSync(join(__dirname, `../public/images/issuer-icons/${stem}.svg`));

test("provider titles normalise the way upstream normalises them", () => {
    expect(normalizeProviderTitle("GitHub")).toBe("github");
    expect(normalizeProviderTitle("Brave Creators")).toBe("bravecreators");
    expect(normalizeProviderTitle("  A B  ")).toBe("ab");
});

test("simple icon names fold accents and spell out punctuation", () => {
    expect(normalizeSimpleIconName(".net")).toBe("dotnet");
    expect(normalizeSimpleIconName("1&1")).toBe("1and1");
    expect(normalizeSimpleIconName("c++")).toBe("cplusplus");
    expect(normalizeSimpleIconName("/e/")).toBe("e");
    expect(normalizeSimpleIconName("1.1.1.1")).toBe("1dot1dot1dot1");
    expect(
        normalizeSimpleIconName("  áàâäãéèêëíìîïóòôöúùûüçñřšż-:!'_° "),
    ).toBe("aaaaaeeeeiiiioooouuuucnrsz");
    expect(simpleIconAssetStem("github")).toBe("github");
    expect(simpleIconAssetStem("1xbet", "1x_bet")).toBe("1x_bet");
});

test("domain, case and spacing variants still resolve a bundled brand", () => {
    const catalog = createIconCatalog(registry, assetExists);
    const binance = catalog.resolve("Binance");
    expect(binance).toBeDefined();
    for (const variant of [
        "Binance.com",
        "BINANCE.COM",
        " binance . com ",
        "www.Binance.com",
        "https://www.binance.com/login?next=1",
        "Binance (Main)",
    ])
        expect(catalog.resolve(variant), variant).toBe(binance);
    expect(catalog.resolve("accounts.google.com")?.stem).toBe("google");
    expect(providerHost("https://Example.com:8443/login")).toBe(
        "example.com",
    );
    expect(providerHost("Example Bank")).toBeUndefined();
});

test("the read-only code card uses the same issuer icon path as the vault card", () => {
    const card = readFileSync(
        join(
            __dirname,
            "../src/components/auth-workers/ReadonlyCodeCard.tsx",
        ),
        "utf8",
    );
    expect(card).toContain("<IssuerIcon");
    expect(card).not.toContain("IssuerAvatar");
});

test("the catalog resolves exact titles, alt names and parenthesised titles", () => {
    const catalog = createIconCatalog(registry, assetExists);
    expect(catalog.icons.length).toBeGreaterThan(600);

    const github = catalog.resolve("GitHub");
    expect(github?.title).toBe("github");

    // Upstream's `resolve_bundled` retries on the part before "(" so a label
    // such as "GitHub (Work)" still finds the brand.
    expect(catalog.resolve("GitHub (Work)")?.stem).toBe(github?.stem);

    // Alt names are lookup keys too (upstream `CustomIconJson::alt_names`).
    const byAlt = catalog.resolve("UIDAI");
    expect(byAlt?.stem).toBe("aadhaar");

    expect(catalog.resolve("   ")).toBeUndefined();
    expect(catalog.resolve("Zed .Dev Service")).toBeUndefined();
});

test("every resolved icon points at a file that exists", () => {
    const catalog = createIconCatalog(registry, assetExists);
    for (const icon of catalog.icons) {
        expect(assetExists(icon.stem), `missing ${icon.stem}.svg`).toBe(true);
        expect(catalog.resolve(icon.title)?.stem).toBe(icon.stem);
    }
});

test("the issuers on the screenshot really have distinct artwork", () => {
    // The cards in the capture use these names; each must resolve to its own
    // file, which is what makes them show four different icons rather than the
    // single placeholder Roye complained about.
    const catalog = createIconCatalog(registry, assetExists);
    const stems = ["Notion", "Amazon", "GitLab", "Dropbox", "GitHub", "Google"].map(
        (issuer) => catalog.resolve(issuer)?.stem,
    );
    expect(stems.every((stem) => typeof stem === "string")).toBe(true);
    expect(new Set(stems).size).toBe(stems.length);
    // A name with no artwork keeps the avatar path, it is not given a stand-in.
    expect(catalog.resolve("Example Bank")).toBeUndefined();
});

test("a wordmark keeps its ratio so it is not drawn a few pixels tall", () => {
    const catalog = createIconCatalog(
        JSON.stringify({ icons: [{ title: "Wide Name" }, { title: "Square Name" }] }),
        () => true,
        (stem) => (stem === "widename" ? 0.16 : undefined),
    );
    expect(catalog.resolve("Wide Name")?.aspect).toBe(0.16);
    expect(catalog.resolve("Square Name")?.aspect).toBeUndefined();
    // The generated table covers the narrow files the app ships.
    expect(issuerIconAspect.name_com).toBeLessThan(0.5);
    expect(issuerIconAspect.notion).toBeUndefined();
});

test("entries whose artwork is absent are dropped, never rendered broken", () => {
    const catalog = createIconCatalog(registry, () => false);
    expect(catalog.icons).toHaveLength(0);
    expect(catalog.resolve("GitHub")).toBeUndefined();
});

test("the avatar seed matches upstream's FNV-1a case", () => {
    // Upstream test: `avatarSeedForIdentity('alice@example.com') == 2493822278`.
    expect(avatarSeedForIdentity("alice@example.com")).toBe(2493822278);
    expect(avatarSeedForIdentity(" Alice@Example.com ")).toBe(2493822278);
});

test("the avatar picks a stable colour, an initial and a readable foreground", () => {
    const first = avatarColorFor("Example Bank", false);
    expect(avatarColorFor("Example Bank", false)).toBe(first);
    expect(first).toMatch(/^#[0-9a-f]{6}$/);
    expect(avatarColorFor("Example Bank", true)).toMatch(/^#[0-9a-f]{6}$/);
    expect(avatarInitialFor("example bank")).toBe("E");
    expect(avatarInitialFor("  ")).toBe("?");
    expect(avatarTextColorFor("#ffffff")).toBe("#000");
    expect(avatarTextColorFor("#161616")).toBe("#fff");
    expect(fallbackAvatar("", false)).toBeUndefined();
    expect(fallbackAvatar("GitHub", false)?.initial).toBe("G");
});
