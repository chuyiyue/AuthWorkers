import { VaultIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import type { Theme } from "@mui/material";
import React, { useEffect, useState } from "react";
import { AppButton } from "./ui";
import { tileBacking, tileBackingDark, tileRing } from "./icon-shape";

/**
 * The two data sources this deployment knows about, and the one place their
 * names, icons and identity live.
 *
 * - `kv` is this deployment's own vault. It is the primary source and is always
 *   present.
 *
 * - `ente` is the optional Ente Auth binding. Until round four it showed Ente's
 *   outline (`app-icons/auth.svg`), which reads as the duck mark next to the
 *   heading and is not the icon people have on their phones. It now uses Ente
 *   Auth's own default launcher icon — purple tile, white `e` in a shield —
 *   copied from the upstream repository's
 *   `mobile/apps/auth/android/.../mipmap-xxxhdpi/icon_default.png`. The file is
 *   shipped with this app under `public/images/app-icons/`; nothing is fetched
 *   remotely. If it is ever missing the tile falls back to a drawn glyph instead
 *   of the browser's broken-image box.
 *
 * Both sources can also be given one of the project's own logos (see
 * `source-icons.ts`); `markSrc` overrides the built-in mark wherever a source is
 * drawn, so the card, the filter and the per-entry source tag stay in step.
 */
export type DataSourceID = "kv" | "ente";

/** Ente Auth's default logo, vendored from the upstream repository. */
export const enteAuthLogoSrc = "/images/app-icons/ente-auth-default.png";

/**
 * Source mark at list size. KV uses the app's own glyph, Ente uses its launcher
 * icon; `markSrc` replaces either with a chosen project logo.
 *
 * The mark is always drawn in the source's own colours. `active` used to mean
 * the opposite of what every caller meant by it: `true` — the default, passed by
 * every list, filter and form — painted the mark at 45% opacity under
 * `grayscale(1)`, which is why the Ente purple `e` and the onme `O` came out
 * grey on the cards, the data-source page and the filter. Nothing greys a mark
 * any more: a source that is not available says so in words beside the row
 * (`SourceFilter` passes `disabledReason`), which reads where a greyed tile did
 * not. The flag stays for callers and no longer changes the colour.
 */
export const DataSourceIcon: React.FC<{
    source: DataSourceID;
    /** Whether the source is available; no longer changes the mark's colour. */
    active?: boolean;
    size?: "list" | "inline";
    /** Chosen logo for this source; drawn as a plain tile, background included. */
    markSrc?: string;
}> = ({ source, size = "list", markSrc }) => {
    const dimension = size == "list" ? 36 : 20;
    const [failed, setFailed] = useState(false);

    useEffect(() => setFailed(false), [markSrc]);

    // Radius is a fifth of the tile, so a 20 px mark has corners the eye can
    // actually read. It used to be 6 px at both sizes, which on the small mark
    // rounded away most of its own square.
    const radius = Math.round(dimension / 5);

    if (markSrc && !failed) {
        return (
            <Box
                aria-hidden
                component="img"
                src={markSrc}
                alt=""
                draggable={false}
                onError={() => setFailed(true)}
                sx={{
                    width: dimension,
                    height: dimension,
                    flexShrink: 0,
                    borderRadius: `${radius}px`,
                }}
            />
        );
    }

    const logo = source == "ente" ? enteAuthLogoSrc : undefined;
    if (logo && !failed) {
        return (
            <Box
                aria-hidden
                component="img"
                data-ente-mark=""
                src={logo}
                alt=""
                draggable={false}
                onError={() => setFailed(true)}
                sx={{
                    width: dimension,
                    height: dimension,
                    flexShrink: 0,
                    // The file is a full-bleed square logo; the corner radius is
                    // the only thing this app adds, so it stays crisp at 40 or 20.
                    borderRadius: `${radius}px`,
                }}
            />
        );
    }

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
                borderRadius: `${radius}px`,
                // Same rule as the issuer tiles: a mark always sits on its own
                // backing, never on whatever surface it happens to be drawn on,
                // so a glyph-only source does not read as an empty box.
                color: "accent.main",
                backgroundColor: tileBacking,
                boxShadow: tileRing,
                ...theme.applyStyles("dark", {
                    backgroundColor: tileBackingDark,
                }),
            })}
        >
            <HugeiconsIcon
                icon={VaultIcon}
                size={size == "list" ? 19 : 13}
                strokeWidth={1.8}
            />
        </Box>
    );
};

/** The source's mark plus its name, for menus and list rows. */
export const DataSourceLabel: React.FC<{
    source: DataSourceID;
    label: string;
    active?: boolean;
    markSrc?: string;
}> = ({ source, label, active, markSrc }) => (
    <Stack direction="row" sx={{ gap: 1, alignItems: "center", minWidth: 0 }}>
        <DataSourceIcon
            {...{ source, active }}
            size="inline"
            {...{ markSrc }}
        />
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
    const sx = (theme: Theme) => ({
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
        <AppButton
            label={`# ${label}`}
            size="row"
            tone={selected ? "primary" : "secondary"}
            onClick={onClick}
            aria-pressed={!!selected}
            sx={{ maxWidth: "100%" }}
        />
    ) : (
        <Box component="span" sx={sx}>
            {contents}
        </Box>
    );
};
