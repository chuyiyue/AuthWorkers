import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback } from "react";
import { activeNavRoute, navDestinations, type AppRoute } from "./navigation";

/**
 * The app's navigation, as a row under the header on screens wide enough to
 * hold it.
 *
 * A phone gets no bottom bar: the four entries here were a second copy of the
 * header menu, and the bar covered the bottom of every page. The header menu
 * already carries data sources, export, about and sign-out, so the phone
 * navigates from there and the content reaches the home indicator safely.
 *
 * The entries, their order, their targets and the current-page highlight come
 * from `navigation.ts` once, so the bar and the menu cannot drift apart. It is
 * rendered as a `nav` landmark with `aria-current="page"` on the active entry,
 * and every entry keeps a press state (`:active`) besides its hover style.
 */
export const AppNav: React.FC<{ pathname?: string }> = ({ pathname }) => {
    const router = useRouter();
    const current = activeNavRoute(pathname ?? router.pathname);

    const go = useCallback(
        (href: AppRoute) => {
            if (href === current) return;
            void router.push(href);
        },
        [current, router],
    );

    return (
        <Stack
            component="nav"
            aria-label={t("aw_nav_label")}
            direction="row"
            sx={(theme) => ({
                display: { xs: "none", sm: "flex" },
                flexShrink: 0,
                justifyContent: "center",
                gap: 0.5,
                px: { sm: 3 },
                pb: 1,
                [theme.breakpoints.up("md")]: {
                    justifyContent: "flex-start",
                    mx: "auto",
                    width: "100%",
                    maxWidth: 1280,
                },
            })}
        >
            {navDestinations.map((destination) => (
                <NavEntry
                    key={destination.href}
                    {...destination}
                    selected={current === destination.href}
                    onSelect={go}
                />
            ))}
        </Stack>
    );
};

interface NavEntryProps {
    href: AppRoute;
    labelKey: string;
    icon: typeof import("@hugeicons/core-free-icons").ShieldKeyIcon;
    selected: boolean;
    onSelect: (href: AppRoute) => void;
}

const NavEntry: React.FC<NavEntryProps> = ({
    href,
    labelKey,
    icon,
    selected,
    onSelect,
}) => {
    const label = t(labelKey);
    return (
        <FocusVisibleButton
            color="secondary"
            aria-label={label}
            title={label}
            aria-current={selected ? "page" : undefined}
            onClick={() => onSelect(href)}
            sx={(theme) => ({
                minWidth: 0,
                flex: "0 0 auto",
                height: 38,
                px: 1.25,
                py: 0,
                gap: 0.75,
                flexDirection: "row",
                borderRadius: "10px",
                fontSize: 13,
                fontWeight: 700,
                textTransform: "none",
                color: selected ? "accent.main" : "text.muted",
                backgroundColor: selected
                    ? "rgba(150, 16, 214, 0.09)"
                    : "transparent",
                "&:hover": {
                    backgroundColor: selected
                        ? "rgba(150, 16, 214, 0.13)"
                        : "rgba(0, 0, 0, 0.05)",
                },
                "&:active": {
                    backgroundColor: selected
                        ? "rgba(150, 16, 214, 0.18)"
                        : "rgba(0, 0, 0, 0.09)",
                },
                "&.Mui-focusVisible": {
                    outline: "2px solid",
                    outlineColor: "accent.main",
                    outlineOffset: 2,
                },
                ...theme.applyStyles("dark", {
                    color: selected ? "#c76cff" : "text.muted",
                    backgroundColor: selected
                        ? "rgba(199, 108, 255, 0.16)"
                        : "transparent",
                    "&:hover": {
                        backgroundColor: selected
                            ? "rgba(199, 108, 255, 0.2)"
                            : "rgba(255, 255, 255, 0.07)",
                    },
                    "&:active": {
                        backgroundColor: selected
                            ? "rgba(199, 108, 255, 0.26)"
                            : "rgba(255, 255, 255, 0.12)",
                    },
                }),
            })}
        >
            <Box sx={{ display: "flex" }}>
                <HugeiconsIcon
                    icon={icon}
                    size={17}
                    strokeWidth={selected ? 2.2 : 1.8}
                />
            </Box>
            <Typography
                component="span"
                sx={{
                    fontSize: 13,
                    fontWeight: 700,
                    lineHeight: "14px",
                    whiteSpace: "nowrap",
                }}
            >
                {label}
            </Typography>
        </FocusVisibleButton>
    );
};
