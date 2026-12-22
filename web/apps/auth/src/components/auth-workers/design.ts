import type { Theme } from "@mui/material";

/**
 * The numbers and colours every screen shares.
 *
 * Before this file each screen carried its own copy: three card radii, five
 * "secondary button" style objects, four list-row heights, and a different
 * background white per surface. That is what made the same visual element look
 * like a different one from page to page. The values live here once; the
 * components below read them and the screens only pass data and copy.
 *
 * Dark mode follows the existing theme rather than a second palette: the ground
 * and the surfaces stay off-black (#161616 / #1f1f1f), which is what the app
 * already used, so nothing flips to pure black.
 */

/** Ground the whole app sits on. */
export const groundLight = "#f4f4f4";
export const groundDark = "#161616";

/** Raised surfaces: header controls, cards, menus. */
export const surfaceLight = "#ffffff";
export const surfaceDark = "#1f1f1f";

/** Recessed surfaces: chips, small buttons, inline controls. */
export const controlLight = "#f4f4f4";
export const controlDark = "#262626";

/** Hover and press tints for the interactive surfaces. */
export const hoverLight = "#ececec";
export const hoverDark = "#2b2b2b";
export const pressLight = "#e2e2e2";
export const pressDark = "#333333";

/** Row heights. A list row is 56 px: tall enough for two lines, short enough
 * that a phone shows a real list instead of one row per screen. */
export const rowMinHeight = 56;

/**
 * The wider columns the code list may take on a desktop: `grid` spreads to
 * `pageGridWidth` so its auto-fill settles on three or four columns instead of
 * two, `large` stops at `pageWideWidth`. Everything else — settings, data
 * sources, the form, the trash — keeps `pageMaxWidth`.
 */
export const pageWideWidth = 960;
export const pageGridWidth = 1120;

/** The one content width for every screen, so the text column never changes
 * size when the reader moves between pages. */
export const pageMaxWidth = 760;

/**
 * A screen's content column, from the whole phone up to `width`. The padding
 * lives here so the app bar below can line up with it exactly.
 */
export const pageColumnSx = (width: number) => ({
    width: "100%",
    maxWidth: { xs: "100%", sm: width },
    mx: "auto",
    px: { xs: 1.5, sm: 2 },
});

/**
 * The app bar's column: the content's own edge, plus the same padding and the
 * desktop padding on the other side. A page that grows keeps its header, its
 * title and its cards on one left edge instead of the header ending short of
 * the list.
 */
export const appBarColumnSx = (width: number) => ({
    width: "100%",
    maxWidth: { xs: "100%", sm: width + 32 },
    mx: "auto",
    pl: { xs: 1.5, sm: 2 },
    pr: { xs: 1.5, sm: 2 },
});

/** One border for cards, rows and menus. */
export const borderWidth = "1px";

/** Radii: the page card, the inner card, the control. */
export const radiusPage = "18px";
export const radiusCard = "14px";
export const radiusControl = "9px";
export const radiusPill = "999px";

/**
 * Type scale. Three sizes only: a page title, a row title, and the muted
 * subtitle/supporting line that sits under either. Sizes are in px because the
 * app has always used px and the screenshots are compared at fixed widths.
 */
export const fontSize = {
    pageTitle: 19,
    sectionTitle: 14.5,
    rowTitle: 14,
    body: 13,
    caption: 12,
    micro: 11,
} as const;

/** The card surface: every panel on every screen. */
export const cardSx = (theme: Theme) => ({
    borderRadius: radiusCard,
    border: `${borderWidth} solid`,
    borderColor: "stroke.faint",
    backgroundColor: surfaceLight,
    overflow: "hidden",
    ...theme.applyStyles("dark", { backgroundColor: surfaceDark }),
});

/** A card's inner padding, for the parts that are not rows. */
export const cardPadding = { xs: 1.5, sm: 2 } as const;

/**
 * The three ways the code list can be drawn, and what each one changes.
 *
 * This is the one place the numbers live: a layout names a column template, the
 * card's padding and code size, and the column width its grid repeats on. The
 * card and the list both read it, so "large" cannot mean one size on the card
 * and another in the gap. `pageGridWidth` and `pageWideWidth` are above; the
 * compact row keeps `pageMaxWidth`, because a row that wide is already hard to
 * scan.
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
    list: {
        pageWidth: pageMaxWidth,
        /** One row per code, in one column. */
        columns: "1fr",
        gap: 0.5,
        codeSize: 19,
        codeLineHeight: "23px",
        cardX: 1.5,
        cardTop: 0.75,
        cardBottom: 0.75,
        cardGap: 0.5,
        issuerSize: 20,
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
 * fixed few and says `+n` for the rest. The compact row has half the room and
 * passes `1`; the read-only card, which has no buttons on the line, uses the
 * default.
 */
export const visibleTagCount = 2;

/** The compact row shares its line with the code and both buttons, so it
 * lists one tag and counts from there. */
export const rowVisibleTagCount = 1;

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

/** The pinned app bar at the top of every signed-in screen. Its column follows
 * the page's width, so a wider list keeps the brand on the same left edge. */
export const appBarSx = (theme: Theme, width: number = pageMaxWidth) => ({
    flexShrink: 0,
    py: { xs: 1, sm: 1.25 },
    gap: 1,
    ...appBarColumnSx(width),
    ...theme.applyStyles("dark", {}),
});

/**
 * The rounded square every toolbar control is, so a back arrow, a small button
 * and the overflow menu line up on the header's centre line.
 */
export const toolButtonSx = (theme: Theme) => ({
    minWidth: 0,
    width: 34,
    height: 34,
    p: 0,
    flexShrink: 0,
    borderRadius: radiusControl,
    color: "text.base",
    backgroundColor: surfaceLight,
    border: `${borderWidth} solid`,
    borderColor: "stroke.faint",
    "&:hover": { backgroundColor: hoverLight },
    "&:active": { backgroundColor: pressLight },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 1,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: surfaceDark,
        "&:hover": { backgroundColor: hoverDark },
        "&:active": { backgroundColor: pressDark },
    }),
});

/** The surface MUI's popups wear, so a menu matches the cards it opens over. */
export const popupPaperSx = (theme: Theme) => ({
    mt: 0.5,
    borderRadius: radiusCard,
    border: `${borderWidth} solid`,
    borderColor: "stroke.faint",
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.12)",
    backgroundImage: "none",
    backgroundColor: surfaceLight,
    maxWidth: "calc(100vw - 24px)",
    ...theme.applyStyles("dark", { backgroundColor: surfaceDark }),
});
