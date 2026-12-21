import { ShieldKeyIcon, VaultIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import React, { useState } from "react";

/**
 * The two data sources this deployment knows about, and the one place their
 * names, icons and identity live.
 *
 * - `kv` is this deployment's own vault. It is the primary source and is always
 *   present; its icon is drawn locally with the icon set.
 *
 * - `ente` is the optional Ente Auth binding. It is an advanced entry, not a
 *   requirement, and its mark is Ente's own file shipped with the app
 *   (`/images/app-icons/auth.svg`), so nothing is fetched remotely. If that file
 *   is ever missing, the tile falls back to a drawn glyph instead of the
 *   browser's broken-image box.
 */
export type DataSourceID = "kv" | "ente";

const enteLogoSrc = "/images/app-icons/auth.svg";

/**
 * Source mark at list size. KV uses the app's own glyph, Ente uses the bundled
 * Ente logo, and the surrounding tile keeps both at the same optical weight.
 */
export const DataSourceIcon: React.FC<{
    source: DataSourceID;
    /** Marks a source whose data is present, dimming one that is not bound. */
    active?: boolean;
    size?: "list" | "inline";
}> = ({ source, active = true, size = "list" }) => {
    const dimension = size == "list" ? 36 : 20;
    const [logoFailed, setLogoFailed] = useState(false);
    return (
        <Box
            aria-hidden
            sx={(theme) => ({
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                width: dimension,
                height: dimension,
                borderRadius: size == "list" ? "10px" : "6px",
                color: active ? "accent.main" : "text.faint",
                backgroundColor: active
                    ? "rgba(150, 16, 214, 0.09)"
                    : "fill.faint",
                ...theme.applyStyles("dark", {
                    backgroundColor: active
                        ? "rgba(199, 108, 255, 0.16)"
                        : "fill.faint",
                }),
            })}
        >
            {source != "ente" || logoFailed ? (
                <HugeiconsIcon
                    icon={source == "kv" ? VaultIcon : ShieldKeyIcon}
                    size={size == "list" ? 19 : 13}
                    strokeWidth={1.8}
                />
            ) : (
                <Box
                    component="img"
                    src={enteLogoSrc}
                    alt=""
                    draggable={false}
                    onError={() => setLogoFailed(true)}
                    sx={{
                        width: size == "list" ? 22 : 14,
                        height: size == "list" ? 22 : 14,
                        opacity: active ? 1 : 0.45,
                        filter: active ? "none" : "grayscale(1)",
                    }}
                />
            )}
        </Box>
    );
};

/** The source's mark plus its name, for menus and list rows. */
export const DataSourceLabel: React.FC<{
    source: DataSourceID;
    label: string;
    active?: boolean;
}> = ({ source, label, active }) => (
    <Stack direction="row" sx={{ gap: 1, alignItems: "center", minWidth: 0 }}>
        <DataSourceIcon {...{ source, active }} size="inline" />
        <Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>
            {label}
        </Typography>
    </Stack>
);

/** A tag, small enough to sit under a code without changing the card rhythm. */
export const TagChip: React.FC<{
    label: string;
    onClick?: () => void;
    selected?: boolean;
}> = ({ label, onClick, selected }) => {
    const contents = (
        <>
            <Box component="span" aria-hidden sx={{ opacity: 0.6 }}>
                #
            </Box>
            {label}
        </>
    );
    const sx = (theme: import("@mui/material").Theme) => ({
        display: "inline-flex",
        alignItems: "center",
        gap: 0.25,
        px: 0.75,
        height: 22,
        borderRadius: "6px",
        fontSize: 11,
        fontWeight: 600,
        lineHeight: "16px",
        flexShrink: 0,
        color: selected ? "#fff" : "text.muted",
        backgroundColor: selected ? "accent.main" : "fill.faint",
        border: "1px solid transparent",
        cursor: onClick ? "pointer" : "default",
        transition: "background-color 120ms ease-in-out",
        ...(onClick && {
            "&:hover": {
                backgroundColor: selected ? "accent.main" : "#ececec",
            },
            "&:focus-visible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: 1,
            },
        }),
        ...theme.applyStyles("dark", {
            backgroundColor: selected ? "accent.main" : "#2b2b2b",
            ...(onClick && {
                "&:hover": {
                    backgroundColor: selected ? "accent.main" : "#333",
                },
            }),
        }),
    });

    return onClick ? (
        <Box
            component="button"
            type="button"
            onClick={onClick}
            aria-pressed={!!selected}
            sx={sx}
        >
            {contents}
        </Box>
    ) : (
        <Box component="span" sx={sx}>
            {contents}
        </Box>
    );
};
