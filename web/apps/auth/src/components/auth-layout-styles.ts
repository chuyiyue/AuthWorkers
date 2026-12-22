import type { Theme } from "@mui/material";

export const islandSurfaceLight = "#fff";
export const islandSurfaceDark = "#212121";
export const controlDark = "#212121";
export const islandControlLight = "#f4f4f4";
export const islandControlDark = "#161616";
export const groundLight = "#f4f4f4";
export const groundDark = "#161616";

export const toolbarButtonSx = (theme: Theme) => ({
    minWidth: 0,
    width: 36,
    height: 36,
    p: 0,
    flexShrink: 0,
    borderRadius: "10px",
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
