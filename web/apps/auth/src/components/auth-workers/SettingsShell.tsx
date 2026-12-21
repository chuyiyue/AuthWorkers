import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack, Typography } from "@mui/material";
import { CustomHead } from "ente-base/components/Head";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback } from "react";
import { groundDark, groundLight } from "../AuthLayout";
import { AppNav } from "./AppNav";
import { appBrandName } from "./brand";
import { backTargetFor, type AppRoute } from "./navigation";
import { AppMenu } from "./primitives";

interface SettingsShellProps extends React.PropsWithChildren {
    /** Already localized page title, also used for the document title. */
    title: string;
    subtitle?: string;
    /**
     * Route to return to. Defaults to the parent the navigation model gives
     * this screen, so a back control cannot point somewhere the hierarchy does
     * not.
     */
    backTo?: AppRoute;
}

/**
 * Frame for the secondary screens (settings, data sources, export, about). It
 * reuses the main screen's ground colours and card rounding so light and dark
 * themes stay consistent without a second layout implementation for mobile.
 *
 * The navigation bars live here too, so every secondary screen carries the same
 * way home and the same current-page highlight as the code list.
 */
export const SettingsShell: React.FC<SettingsShellProps> = ({
    title,
    subtitle,
    backTo,
    children,
}) => {
    const router = useRouter();

    // The back control follows the hierarchy, not the browser history: a link
    // opened in a new tab has no history to go back to, and the history can
    // hold a screen from a different level.
    const parent = backTo ?? backTargetFor(router.pathname);
    const goBack = useCallback(() => {
        if (parent) void router.push(parent);
    }, [parent, router]);

    return (
        <Stack
            sx={(theme) => ({
                minHeight: "100svh",
                backgroundColor: groundLight,
                ...theme.applyStyles("dark", { backgroundColor: groundDark }),
            })}
        >
            <CustomHead
                title={`${title} | ${appBrandName}`}
                description={t("aw_app_description")}
            />
            <Stack
                component="header"
                direction="row"
                sx={{
                    flexShrink: 0,
                    alignItems: "center",
                    gap: 1,
                    px: { xs: 2, sm: 3 },
                    py: { xs: 1.5, sm: 2 },
                }}
            >
                <FocusVisibleButton
                    color="secondary"
                    aria-label={t("go_back")}
                    title={t("go_back")}
                    onClick={goBack}
                    sx={(theme) => ({
                        minWidth: 0,
                        width: 36,
                        height: 36,
                        p: 0,
                        flexShrink: 0,
                        borderRadius: "10px",
                        color: "text.base",
                        backgroundColor: "#fff",
                        "&:hover": { backgroundColor: "#ececec" },
                        ...theme.applyStyles("dark", {
                            backgroundColor: "#212121",
                            "&:hover": { backgroundColor: "#2b2b2b" },
                        }),
                    })}
                >
                    <HugeiconsIcon
                        icon={ArrowLeft01Icon}
                        size={18}
                        strokeWidth={2}
                    />
                </FocusVisibleButton>
                <Typography
                    component="h1"
                    noWrap
                    sx={{ flex: 1, fontSize: 16, fontWeight: 700 }}
                >
                    {title}
                </Typography>
                <AppMenu
                    onDataSources={() => void router.push("/data-sources")}
                    onExport={() => void router.push("/export")}
                    onAbout={() => void router.push("/about")}
                    onLogout={() => void router.push("/logout")}
                />
            </Stack>
            <AppNav pathname={router.pathname} />
            <Stack
                component="main"
                sx={(theme) => ({
                    flex: 1,
                    mx: "auto",
                    width: "100%",
                    maxWidth: 720,
                    px: { xs: 2, sm: 3 },
                    // No fixed bottom bar any more, so the page ends at the
                    // home indicator instead of reserving a bar's height.
                    pb: {
                        xs: "calc(24px + env(safe-area-inset-bottom))",
                        sm: 4,
                    },
                    gap: 2,
                    [theme.breakpoints.up("sm")]: { borderRadius: "20px" },
                })}
            >
                {subtitle && (
                    <Typography
                        component="p"
                        sx={{
                            m: 0,
                            fontSize: 13,
                            fontWeight: 500,
                            lineHeight: "20px",
                            color: "text.muted",
                            textWrap: "pretty",
                        }}
                    >
                        {subtitle}
                    </Typography>
                )}
                {children}
            </Stack>
        </Stack>
    );
};
