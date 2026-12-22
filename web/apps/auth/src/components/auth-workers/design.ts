import type { Theme } from "@mui/material";
import { authTheme } from "ente-base/components/utils/theme";
import {
    groundDark,
    groundLight,
    topBarSx,
} from "../auth-layout-styles";

export const rowMinHeight = 48;
export const rowIconSize = 20;
export const settingsRowHeight = 52;
export const settingsRowIconSize = 30;
export const settingsRowIconRadius = "9px";
export const codeCardRadius = "20px";

export const rowGap = 1.25;

export const pageMaxWidth = 760;
export const pageWideWidth = 960;
export const pageGridWidth = 1120;

export const pageColumnSx = (width: number) => ({
    width: "100%",
    maxWidth: width,
    mx: "auto",
    px: topBarSx.px,
});

export const fontSize = {
    sectionTitle: authTheme.typography.body.fontSize,
    rowTitle: authTheme.typography.body.fontSize,
    body: authTheme.typography.small.fontSize,
    caption: authTheme.typography.small.fontSize,
    micro: authTheme.typography.mini.fontSize,
};

export const cardSx = {
    borderRadius: 1,
    border: "1px solid",
    borderColor: "divider",
    backgroundColor: "background.paper",
    overflow: "hidden",
};

/**
 * The two ways the code list can be drawn, and what each one changes.
 *
 * This is the one place the numbers live: a layout names a column template, the
 * card's padding and code size, and the column width its grid repeats on. The
 * card and the list both read it, so "large" cannot mean one size on the card
 * and another in the gap. `pageGridWidth` and `pageWideWidth` are above.
 */
export const codeLayouts = {
    grid: {
        /** Content column for the list. */
        pageWidth: pageGridWidth,
        /** One surface per code, side by side. */
        columns: "repeat(auto-fill, minmax(290px, 1fr))",
        gap: 1.25,
        /** The code figure: large enough to read across a desk. */
        codeSize: 30,
        codeLineHeight: "34px",
        /** The card's own padding, per breakpoint. */
        cardX: 2,
        cardTop: 1.5,
        cardBottom: 1.5,
        cardGap: 1.25,
        issuerSize: 20,
    },
    large: {
        pageWidth: pageWideWidth,
        /**
         * Two on a desk (a 380 px track under a 960 px column cannot fit three),
         * one on a phone, where the list keeps its own single-column rule.
         */
        columns: "repeat(auto-fill, minmax(380px, 1fr))",
        gap: 1.5,
        codeSize: 40,
        codeLineHeight: "46px",
        cardX: 2.5,
        cardTop: 2,
        cardBottom: 2,
        cardGap: 1.5,
        issuerSize: 24,
    },
} as const;

/** What one layout calls for. */
export type CodeLayout = keyof typeof codeLayouts;

/**
 * How many tags a code card's title row lists before it counts the rest.
 *
 * Tags sit on the issuer's line so a card does not grow a chip row of its own.
 * That line is shared with the name, the source marks and two icon buttons, and
 * a tag never wraps or pushes the row past the card's edge, so the row shows a
 * fixed few and says `+n` for the rest. The read-only card, which has no
 * buttons on the line, uses the same default.
 */
export const visibleTagCount = 2;

/** The tags a title row actually draws. */
export const shownTags = (tags: string[], max = visibleTagCount): string[] =>
    tags.slice(0, max);

/** How many tags the row folded into its `+n` counter. */
export const hiddenTagCount = (tags: string[], max = visibleTagCount): number =>
    Math.max(0, tags.length - max);

/** Ground + width for a screen. */
export const pageGroundSx = (theme: Theme) => ({
    minHeight: "100svh",
    backgroundColor: groundLight,
    ...theme.applyStyles("dark", { backgroundColor: groundDark }),
});

export const appBarSx = (width: number) => ({
    ...topBarSx,
    ...pageColumnSx(width),
});
