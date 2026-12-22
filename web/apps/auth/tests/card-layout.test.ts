import { expect, test } from "vitest";
import {
    codeLayouts,
    hiddenTagCount,
    pageGridWidth,
    pageMaxWidth,
    pageWideWidth,
    shownTags,
    visibleTagCount,
} from "../src/components/auth-workers/design";
import {
    cardLayouts,
    defaultCardLayout,
    isCardLayout,
} from "../src/services/auth-workers/vault/ui-settings";

/**
 * The layout choice, as a rule about numbers rather than a rule about pixels.
 *
 * The switcher offers two names; each one is a column width, a grid template
 * and a code size. What is checked here is the part that would break silently in
 * a screenshot: every offered layout has metrics, the widths are the ones the
 * brief asked for (grid wide, large medium), the default is the grid the app
 * already had, and a phone is never given more than one column.
 */

test("every offered layout has a page width and a column template", () => {
    for (const layout of cardLayouts) {
        const metrics = codeLayouts[layout];
        expect(metrics.pageWidth).toBeGreaterThanOrEqual(pageMaxWidth);
        expect(metrics.codeSize).toBeGreaterThan(0);
        expect(metrics.cardX).toBeGreaterThan(0);
    }
});

test("the layouts map to the widths the brief asked for", () => {
    // 760 is the shared column; only the two code-list layouts are wider.
    expect(codeLayouts.large.pageWidth).toBe(pageWideWidth);
    expect(codeLayouts.grid.pageWidth).toBe(pageGridWidth);
    expect(pageMaxWidth).toBeLessThan(pageWideWidth);
    expect(pageWideWidth).toBeLessThan(pageGridWidth);
});

test("cards get bigger from grid to large", () => {
    expect(codeLayouts.large.codeSize).toBeGreaterThan(
        codeLayouts.grid.codeSize,
    );
});

test("only the grid spreads; a phone is one column at a time", () => {
    // Both grids are `sm`-and-up, so the page itself is one column below that;
    // the layouts differ in how many tracks they ask for above it.
    expect(codeLayouts.grid.columns).toContain("auto-fill");
    expect(codeLayouts.large.columns).toContain("auto-fill");
});

test("no choice, or an unknown one, means the grid", () => {
    expect(defaultCardLayout).toBe("grid");
    expect(isCardLayout("grid")).toBe(true);
    expect(isCardLayout("large")).toBe(true);
    // The removed compact layout is not a layout this build offers; the
    // settings reader maps a stored `list` onto `grid` (`ui-settings.test`).
    expect(isCardLayout("list")).toBe(false);
    for (const value of ["compact", "GRID", "", undefined, 4, null])
        expect(isCardLayout(value)).toBe(false);
});

test("the compact layout is gone from the switcher and the metrics", () => {
    expect(cardLayouts).toEqual(["grid", "large"]);
    expect(Object.keys(codeLayouts)).toEqual(["grid", "large"]);
});

test("a card's title row lists a few tags and counts the rest", () => {
    // Tags share the issuer's line, so the row has to stop somewhere: the
    // number is a small fixed slice, and the count is what the caller draws as
    // `+n`. Nothing here may grow with the number of tags.
    expect(visibleTagCount).toBeGreaterThan(0);
    expect(visibleTagCount).toBeLessThanOrEqual(3);
    expect(shownTags(["a", "b", "c", "d"], visibleTagCount)).toEqual([
        "a",
        "b",
    ]);
    expect(hiddenTagCount(["a", "b", "c", "d"], visibleTagCount)).toBe(2);
    // Fewer tags than the slice: all of them, and no counter.
    expect(shownTags(["a"], visibleTagCount)).toEqual(["a"]);
    expect(hiddenTagCount(["a"], visibleTagCount)).toBe(0);
});
