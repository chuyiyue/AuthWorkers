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

/** One content width for every screen, so the text column never changes size
 * when the reader moves between pages. */
export const pageMaxWidth = 760;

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

/** Ground + width for a screen. */
export const pageGroundSx = (theme: Theme) => ({
    minHeight: "100svh",
    backgroundColor: groundLight,
    ...theme.applyStyles("dark", { backgroundColor: groundDark }),
});

/** The pinned app bar at the top of every signed-in screen. */
export const appBarSx = (theme: Theme) => ({
    flexShrink: 0,
    px: { xs: 1.5, sm: 2 },
    py: { xs: 1, sm: 1.25 },
    gap: 1,
    width: "100%",
    maxWidth: pageMaxWidth + 64,
    mx: "auto",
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
