import { Box } from "@mui/material";
import React, { useEffect, useState } from "react";
import {
    avatarColorFor,
    avatarInitialFor,
    avatarTextColorFor,
    issuerIconAssetURL,
    loadIconCatalog,
    type BundledIcon,
} from "./issuer-icons";
import {
    artScaleFor,
    tileBacking,
    tileBackingDark,
    tileRing,
} from "./icon-shape";

/**
 * The issuer mark a code card shows, drawn the way Ente Auth draws it.
 *
 * Three states, in the order upstream tries them:
 *
 * 1. a bundled brand icon from the vendored catalogue, on the brand colour when
 *    the registry gives one and on a neutral backing when it does not;
 * 2. the same tile with the artwork scaled to the tile;
 * 3. the letter avatar: initial on a colour derived from the name.
 *
 * Round four fixed two things here. The artwork was drawn at 62% of a 40 px
 * circle, which is 25 px, and a logo that declares no background (the majority of
 * the 631 files) filled most of that 25 px box — so next to the data source marks
 * it read as a blank or half-empty tile, which is why the list looked like it was
 * using one placeholder for everything. It is now 72% on a white backing with a
 * hairline ring, and a file whose own aspect ratio is extreme is drawn at full
 * size instead of being scaled down by its long edge.
 *
 * State 3 is also the `onError` path, so a missing file degrades to a readable
 * tile instead of the browser's broken-image box. No remote image is requested.
 */

interface IssuerIconProps {
    issuer: string;
    size: number;
}

export const IssuerIcon: React.FC<IssuerIconProps> = ({ issuer, size }) => {
    const [icon, setIcon] = useState<BundledIcon | undefined>(undefined);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let alive = true;
        setFailed(false);
        void loadIconCatalog().then((loaded) => {
            if (alive) setIcon(loaded.resolve(issuer));
        });
        return () => {
            alive = false;
        };
    }, [issuer]);

    if (!icon || failed) return <LetterAvatar issuer={issuer} size={size} />;

    // A brand with a registry colour gets its own disc; a brand without one gets
    // the neutral backing, never "transparent", so the tile has edges.
    const background = icon.rgb ?? tileBacking;
    const artSize = Math.round(size * artScaleFor(icon.aspect));
    const tint = icon.rgb ? avatarTextColorFor(icon.rgb) : undefined;

    return (
        <Box
            aria-hidden
            data-issuer-icon={icon.stem}
            sx={(theme) => {
                const ring =
                    !icon.rgb ||
                    (theme.palette.mode === "dark" &&
                        avatarTextColorFor(icon.rgb) === "#fff");
                return {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    width: size,
                    height: size,
                    borderRadius: "50%",
                    overflow: "hidden",
                    backgroundColor: background,
                    // Near-black or missing artwork gets a ring in dark mode, so
                    // the circle does not vanish into the surface.
                    boxShadow: ring ? tileRing : "none",
                    ...theme.applyStyles("dark", {
                        backgroundColor: icon.rgb ?? tileBackingDark,
                    }),
                };
            }}
        >
            <Box
                component="img"
                src={issuerIconAssetURL(icon.stem)}
                alt=""
                draggable={false}
                onError={() => setFailed(true)}
                sx={{
                    width: artSize,
                    height: artSize,
                    objectFit: "contain",
                    ...(tint && {
                        filter:
                            tint === "#fff"
                                ? "brightness(0) invert(1)"
                                : "brightness(0)",
                    }),
                }}
            />
        </Box>
    );
};

/** Upstream's fallback avatar: initial on a per-name colour, never an empty box. */
const LetterAvatar: React.FC<{ issuer: string; size: number }> = ({
    issuer,
    size,
}) => (
    <Box
        aria-hidden
        sx={(theme) => {
            const background = avatarColorFor(issuer, theme.palette.mode === "dark");
            return {
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                width: size,
                height: size,
                borderRadius: "50%",
                backgroundColor: background,
                color: avatarTextColorFor(background),
                fontSize: Math.max(9, Math.round(size * 0.42)),
                fontWeight: 700,
                lineHeight: 1,
                userSelect: "none",
            };
        }}
    >
        {avatarInitialFor(issuer)}
    </Box>
);
