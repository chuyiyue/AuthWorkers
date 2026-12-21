import { expect, test, vi } from "vitest";

// The locale modules import their shared half through the app alias, which only
// the Next build resolves; the dictionaries themselves are plain objects.
vi.mock("@/components/auth-workers/export-strings", () => ({
    exportEnUS: {},
    exportZhCN: {},
    exportZhTW: {},
}));

import { enUS } from "../src/i18n/enUS";
import { vaultEnUS, vaultZhCN, vaultZhTW } from "../src/i18n/vault";
import { zhCN } from "../src/i18n/zhCN";
import { zhTW } from "../src/i18n/zhTW";

/**
 * The three dictionaries must describe the same keys. A missing translation
 * falls back to English at runtime, which reads like a half-applied language
 * switch rather than a bug, so it is checked here instead.
 */
const dictionaries: [string, Record<string, unknown>][] = [
    ["en-US", { ...enUS, ...vaultEnUS }],
    ["zh-CN", { ...zhCN, ...vaultZhCN }],
    ["zh-TW", { ...zhTW, ...vaultZhTW }],
];

test("every language has the same keys", () => {
    const [english, ...others] = dictionaries;
    const keys = Object.keys(english![1]).sort();
    for (const [locale, dictionary] of others) {
        expect(
            Object.keys(dictionary).sort(),
            `${locale} keys differ from en-US`,
        ).toEqual(keys);
    }
});

test("no user-visible string ends with a full stop", () => {
    // The brief's rule: a label or a short status line has no trailing period;
    // anything longer belongs in a ⓘ bubble.
    const offenders: string[] = [];
    for (const [locale, dictionary] of dictionaries) {
        for (const [key, value] of Object.entries(dictionary)) {
            if (typeof value !== "string") continue;
            const text = value.trim();
            if (text.endsWith(".") || text.endsWith("。")) {
                offenders.push(`${locale}:${key}`);
            }
        }
    }
    expect(offenders).toEqual([]);
});

test("placeholders match across languages", () => {
    const placeholders = (value: unknown) =>
        typeof value === "string"
            ? [...value.matchAll(/\{\{(\w+)\}\}/g)]
                  .map(([, name]) => name)
                  .sort()
            : [];
    const [, ...others] = dictionaries;
    for (const [locale, dictionary] of others) {
        for (const [key, value] of Object.entries(dictionaries[0]![1])) {
            expect(
                placeholders(dictionary[key]),
                `${locale}:${key} placeholders differ`,
            ).toEqual(placeholders(value));
        }
    }
});
