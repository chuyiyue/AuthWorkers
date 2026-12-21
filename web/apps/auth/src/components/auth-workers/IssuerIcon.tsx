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

/**
 * The issuer mark a code card shows, drawn the way Ente Auth draws it.
 *
 * Three states, in the order upstream tries them:
 *
 * 1. a bundled brand icon from the vendored catalogue, tinted with the brand
 *    colour on a circle (white circle and full-bleed artwork for `fill` entries);
 * 2. the same circle with the monochrome artwork knocked out to white when the
 *    registry gives no colour;
 * 3. the letter avatar: initial on a colour derived from the name.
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
        void loadIconCatalog().then((loaded) => {
            if (alive) setIcon(loaded.resolve(issuer));
        });
        return () => {
            alive = false;
        };
    }, [issuer]);

    if (!icon || failed) return <LetterAvatar issuer={issuer} size={size} />;

    const background = icon.fill ? "#fff" : (icon.rgb ?? "transparent");
    const artSize = Math.round(size * (icon.fill ? 1 : 0.62));
    const tint = icon.fill || !icon.rgb ? undefined : avatarTextColorFor(icon.rgb);

    return (
        <Box
            aria-hidden
            sx={(theme) => {
                const ring =
                    theme.palette.mode === "dark" &&
                    icon.rgb !== undefined &&
                    avatarTextColorFor(icon.rgb) === "#fff";
                return {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    width: size,
                    height: size,
                    borderRadius: "50%",
                    backgroundColor: background,
                    // Upstream rings near-black artwork in dark mode so the
                    // circle does not vanish into the surface.
                    boxShadow: ring
                        ? `inset 0 0 0 1px ${theme.vars?.palette.stroke.muted ?? "#3a3a3a"}`
                        : "none",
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
