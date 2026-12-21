import { Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography, type SxProps, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React from "react";
import { sourceIconLabel, sourceIconOptions } from "./source-icons";

/**
 * The eight bundled logos, as a radio group of tiles.
 *
 * Two tiles per row on a phone, four wherever there is room. Each tile is the
 * logo at the size it will actually be drawn at (36 px on the list) plus its
 * name, and the chosen one carries a tick and a ring, so "which one is selected"
 * is answerable without reading the names.
 *
 * The first tile is "the source's own mark", which clears the stored choice; the
 * eight after it are the project's four logos and Ente Auth's four. Nothing here
 * is fetched: every file is in `public/`.
 */
export const SourceIconPicker: React.FC<{
    source: "kv" | "ente";
    value?: string;
    onChange: (id: string | undefined) => void;
    /** Id of the heading element that names this group. */
    labelledBy: string;
}> = ({ source, value, onChange, labelledBy }) => {
    const options = sourceIconOptions;
    return (
        <Stack
            role="radiogroup"
            aria-labelledby={labelledBy}
            sx={{
                display: "grid",
                gridTemplateColumns: {
                    xs: "repeat(3, minmax(0, 1fr))",
                    sm: "repeat(5, minmax(0, 1fr))",
                },
                gap: 1,
            }}
        >
            <OptionTile
                selected={!value}
                label={t("aw_source_icon_default")}
                onClick={() => onChange(undefined)}
            >
                <DefaultMark source={source} />
            </OptionTile>
            {options.map((option) => (
                <OptionTile
                    key={option.id}
                    selected={value === option.id}
                    label={sourceIconLabel(option)}
                    onClick={() => onChange(option.id)}
                >
                    <Box
                        component="img"
                        src={option.src}
                        alt=""
                        draggable={false}
                        sx={{
                            width: 30,
                            height: 30,
                            borderRadius: "8px",
                            display: "block",
                        }}
                    />
                </OptionTile>
            ))}
        </Stack>
    );
};

/** The tile itself: a swatch, a name and a tick when it is the chosen one. */
const OptionTile: React.FC<{
    selected: boolean;
    label: string;
    onClick: () => void;
    children: React.ReactNode;
}> = ({ selected, label, onClick, children }) => (
    <FocusVisibleButton
        role="radio"
        aria-checked={selected}
        aria-label={label}
        color="secondary"
        onClick={onClick}
        sx={tileSx(selected)}
    >
        <Box sx={{ position: "relative", display: "flex" }}>
            {children}
            {selected && (
                <Box
                    aria-hidden
                    sx={{
                        position: "absolute",
                        right: -6,
                        bottom: -6,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 16,
                        height: 16,
                        borderRadius: "50%",
                        color: "#fff",
                        backgroundColor: "accent.main",
                        border: "2px solid",
                        borderColor: "#fff",
                    }}
                >
                    <HugeiconsIcon
                        icon={Tick02Icon}
                        size={9}
                        strokeWidth={3.4}
                    />
                </Box>
            )}
        </Box>
        <Typography
            noWrap
            sx={{ fontSize: 10.5, fontWeight: 600, color: "text.muted" }}
        >
            {label}
        </Typography>
    </FocusVisibleButton>
);

/** The mark the source draws when no logo is chosen, shown at tile size. */
const DefaultMark: React.FC<{ source: "kv" | "ente" }> = ({ source }) => {
    const src =
        source === "ente"
            ? "/images/app-icons/ente-auth-default.png"
            : undefined;
    if (src)
        return (
            <Box
                component="img"
                src={src}
                alt=""
                draggable={false}
                sx={{ width: 30, height: 30, borderRadius: "8px", display: "block" }}
            />
        );
    return (
        <Box
            aria-hidden
            sx={{
                width: 30,
                height: 30,
                borderRadius: "8px",
                backgroundColor: "fill.faint",
            }}
        />
    );
};

// Typed as the same `SxProps` shape the rest of the app uses, so the theme is
// available for `applyStyles` and the return value stays a plain object.
const tileSx = (selected: boolean): SxProps<Theme> => (theme) => ({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 0.5,
    py: 1,
    px: 0.5,
    minWidth: 0,
    minHeight: 66,
    borderRadius: "10px",
    border: "1px solid",
    borderColor: selected ? "accent.main" : "stroke.faint",
    backgroundColor: selected ? "rgba(150, 16, 214, 0.06)" : "transparent",
    "&:hover": { backgroundColor: "rgba(28, 28, 28, 0.04)" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 1,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: selected ? "rgba(199, 108, 255, 0.14)" : "transparent",
    }),
});
