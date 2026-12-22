import { expect, test, vi } from "vitest";
import { normalizeSettings } from "../src/services/auth-workers/vault/ui-settings";
// `vault.ts` holds the shared `aw_*` strings. The three locale modules import
// through the `@/` alias, which vitest does not resolve here, so the tests read
// the dictionary that defines them instead.
import { vaultEnUS, vaultZhCN, vaultZhTW } from "../src/i18n/vault";

/**
 * The bubble's copy goes through i18next at runtime; here it is looked up in the
 * dictionaries directly, so the test reads the same strings the app ships.
 */
const dictionary = vaultEnUS as Record<string, unknown>;
vi.mock("i18next", () => ({
    t: (key: string, values?: Record<string, unknown>) => {
        const template = dictionary[key];
        if (typeof template !== "string") return undefined;
        return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
            String(values?.[name] ?? ""),
        );
    },
}));
import {
    sourceIconLabel,
    sourceIconOptions,
    sourceIconSrc,
} from "../src/components/auth-workers/source-icons";
import {
    chipTone,
    clockTime,
    syncChipLabel,
} from "../src/components/auth-workers/sync-badges";
import { artScaleFor, issuerArtScale } from "../src/components/auth-workers/icon-shape";

/**
 * Round four: the pieces the data source screen is built from. Each test pins a
 * rule the brief states, so a later change cannot quietly undo it.
 */

test("the eight picker logos are the four project logos and the four Ente Auth ones", () => {
    expect(sourceIconOptions).toHaveLength(8);
    expect(sourceIconOptions.map((option) => option.id)).toEqual([
        "onme-default",
        "onme-dark",
        "onme-light",
        "onme-og",
        "ente-default",
        "ente-dark",
        "ente-light",
        "ente-og",
    ]);
    // Every option points at a file this app ships under `public/`.
    for (const option of sourceIconOptions)
        expect(option.src).toMatch(
            /^\/images\/(brand|app-icons)\/[\w-]+\.(svg|png)$/,
        );
    // Every option has a name in all three languages (an empty string would
    // mean an untranslated tile).
    for (const option of sourceIconOptions)
        expect(sourceIconLabel(option)).toBeTruthy();
});

test("an unknown stored logo id resolves to no file, so the built-in mark is drawn", () => {
    expect(sourceIconSrc("onme-og")).toBe("/images/brand/icon-og.svg");
    expect(sourceIconSrc(undefined)).toBeUndefined();
    expect(sourceIconSrc("from-a-newer-build")).toBeUndefined();
});

test("the logo map survives a settings round trip and drops ids this build cannot use", () => {
    expect(
        normalizeSettings({
            sourceIcons: {
                kv: "onme-dark",
                "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e02": "ente-og",
                broken: 42,
                tooLong: "x".repeat(40),
            },
        }),
    ).toEqual({
        sourceIcons: {
            kv: "onme-dark",
            "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e02": "ente-og",
        },
    });
    // A record written before this field existed still reads.
    expect(normalizeSettings({ locale: "zh-CN" })).toEqual({ locale: "zh-CN" });
});

test("the sync bubble reads as state, then count, then time", () => {
    const at = new Date(2026, 11, 22, 9, 41).getTime();
    const label = (summary: Parameters<typeof syncChipLabel>[0]) =>
        syncChipLabel(summary).split(" · ");
    expect(label({ state: "synced", count: 12, at })).toEqual([
        "Synced",
        "12 codes",
        clockTime(at),
    ]);
    expect(label({ state: "syncing", count: 3 })).toEqual([
        "Syncing",
        "3 codes so far",
    ]);
    expect(label({ state: "failed", at })).toEqual(["Failed", clockTime(at)]);
    // Never a bare state with no numbers: the point of the bubble is the count.
    expect(label({ state: "synced", count: 0 })).toEqual(["Synced", "0 codes"]);
    // A phone row drops the time rather than wrapping the bubble.
    expect(
        syncChipLabel({ state: "synced", count: 12, at }, { withTime: false }),
    ).toBe("Synced · 12 codes");
});

test("a source that has not run in this tab reads as waiting, not as synced", () => {
    const at = new Date(2026, 11, 22, 9, 41).getTime();
    // Opening a page no longer syncs, so the row must not claim a run: it names
    // the last run the vault remembers and waits for the button.
    expect(syncChipLabel({ state: "pending", at })).toBe(
        `Not synced yet · last ${clockTime(at)}`,
    );
    // A source that has never synced has no time to name.
    expect(syncChipLabel({ state: "pending" })).toBe("Not synced yet");
});

test("the pending chip is neutral and the failed chip is red", () => {
    // A waiting source is not a warning and is certainly not a failure.
    expect(chipTone("pending")).toBe("neutral");
    expect(chipTone("failed")).toBe("critical");
    expect(chipTone("synced")).toBe("success");
});

test("artwork is drawn large by default and at full size when the file is a wordmark", () => {
    expect(artScaleFor(undefined)).toBe(issuerArtScale);
    expect(artScaleFor(0.9)).toBe(issuerArtScale);
    expect(artScaleFor(0.16)).toBe(1);
    expect(issuerArtScale).toBeGreaterThan(0.62);
});

test("the three languages agree on the keys round four added or shortened", () => {
    const keys = [
        "aw_datasource_edit_title",
        "aw_datasource_edit_icon",
        "aw_source_icon_default",
        "aw_source_icon_onme_default",
        "aw_source_icon_onme_dark",
        "aw_source_icon_onme_light",
        "aw_source_icon_onme_og",
        "aw_source_icon_ente_default",
        "aw_source_icon_ente_dark",
        "aw_source_icon_ente_light",
        "aw_source_icon_ente_og",
        "aw_datasource_ente_account",
        "aw_sync_state_syncing",
        "aw_sync_state_synced",
        "aw_sync_state_failed",
        "aw_sync_count_syncing",
        "aw_sync_count_synced",
        "aw_sync_time_synced",
        "aw_sync_time_failed",
        "aw_vault_unbind",
    ];
    for (const language of [vaultEnUS, vaultZhCN, vaultZhTW])
        for (const key of keys) expect(language, key).toHaveProperty(key);
    // Shortest noun, not a phrase: the label had to fit a fixed control.
    expect(vaultEnUS.aw_vault_unbind).toBe("Unbind");
    expect(vaultZhCN.aw_vault_unbind).toBe("解绑");
    expect(vaultZhTW.aw_vault_unbind).toBe("解除連結");
    expect(vaultEnUS.aw_datasource_edit_title).toBe("Edit");
    expect(vaultZhCN.aw_datasource_edit_title).toBe("编辑");
    expect(vaultZhTW.aw_datasource_edit_title).toBe("編輯");
    // The note field is gone, so no language still offers its label.
    for (const language of [vaultEnUS, vaultZhCN, vaultZhTW])
        expect(language).not.toHaveProperty("aw_datasource_edit_note");
});
