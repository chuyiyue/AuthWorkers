import type { Theme } from "@mui/material";

export const islandSurfaceLight = "#fff";
export const islandSurfaceDark = "#212121";
export const controlDark = "#212121";
export const islandControlLight = "#f4f4f4";
export const islandControlDark = "#161616";
export const groundLight = "#f4f4f4";
export const groundDark = "#161616";

/**
 * The toolbar control scale: one height, one radius, one spacing step.
 *
 * Every control that can share a line — the app bar's add button and overflow
 * menu, the back arrow, the search field, the source dropdown and the layout
 * switch — is `controlHeight` tall and `controlRadius` round, so a row of them
 * reads as one strip. 40 px is the smallest comfortable phone target for a
 * control that is not a bare icon, and it is what the search field already
 * used, so adopting it costs the other controls padding rather than the field
 * its height.
 *
 * `controlRadius` is 12 px because that is the search field's own radius, and
 * the field is the widest thing on the row: matching the row to it keeps the
 * strip's corners parallel. 12 px is also the account menu's radius
 * (`accountMenuPaperSx`), so the popup a toolbar control opens is cut like the
 * control that opened it. A radius nested inside another surface uses
 * `controlRadius - controlInset` — the segmented group's inset — so the inner
 * and outer corners stay concentric.
 */
export const controlHeight = 40;
export const controlRadiusPx = 12;
export const controlRadius = `${controlRadiusPx}px`;
export const controlInset = 4;
export const controlInnerRadius = `${controlRadiusPx - controlInset}px`;
export const controlGap = 1;
export const controlIconSize = 18;
export const controlPaddingX = 1.5;

/**
 * An icon-only segment. The group is `controlHeight` tall whatever is inside
 * it, and an icon segment fills that height exactly, so a 32 px square with the
 * group's inset removed on both sides — wide enough for an 18 px glyph and a
 * press target a finger can find.
 */
export const segmentWidth = controlHeight - controlInset * 2;

export const toolbarButtonSx = (theme: Theme) => ({
    minWidth: 0,
    width: controlHeight,
    height: controlHeight,
    p: 0,
    flexShrink: 0,
    borderRadius: controlRadius,
    color: "text.base",
    backgroundColor: islandSurfaceLight,
    "&:hover": { backgroundColor: "#ececec" },
    ...theme.applyStyles("dark", {
        backgroundColor: controlDark,
        "&:hover": { backgroundColor: "#2b2b2b" },
    }),
});

export const topBarSx = {
    flexShrink: 0,
    alignItems: "center",
    gap: 1.5,
    px: { xs: 2, sm: 3 },
    py: { xs: 1.5, sm: 2 },
} as const;

export const accountMenuPaperSx = (theme: Theme) => ({
    mt: 1,
    minWidth: 200,
    maxWidth: "calc(100vw - 32px)",
    borderRadius: "12px",
    border: "1px solid",
    borderColor: "divider",
    backgroundImage: "none",
    backgroundColor: islandSurfaceLight,
    ...theme.applyStyles("dark", { backgroundColor: islandSurfaceDark }),
});

export const accountMenuItemSx = {
    gap: 1.5,
    mx: 0.5,
    px: 1.5,
    py: 1.25,
    borderRadius: 1,
    typography: "small",
    fontWeight: "medium",
    minHeight: 40,
} as const;
