import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack, Typography } from "@mui/material";
import { CustomHead } from "ente-base/components/Head";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback } from "react";
import { groundDark, groundLight } from "../AuthLayout";
import { appBrandName } from "./brand";
import { SettingsMenu } from "./primitives";

interface SettingsShellProps extends React.PropsWithChildren {
    /** Already localized page title, also used for the document title. */
    title: string;
    subtitle?: string;
    /** Route to return to; the browser history is the default. */
    backTo?: string;
}

/**
 * Frame for the secondary screens (welcome, data sources, export, about). It
 * reuses the main screen's ground colours and card rounding so light and dark
 * themes stay consistent without a second layout implementation for mobile.
 *
 * The overflow menu here is the app-level menu: on these screens it is the
 * only way back to settings or back out to the login screen.
 */
export const SettingsShell: React.FC<SettingsShellProps> = ({
    title,
    subtitle,
    backTo,
    children,
}) => {
    const router = useRouter();

    // The back control is a plain callback so the same button works for the
    // router and the browser history.
    const goBack = useCallback(() => {
        if (backTo) void router.push(backTo);
        else router.back();
    }, [backTo, router]);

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
                <SettingsMenu
                    onSettings={() => void router.push("/settings")}
                    onLogout={() => void router.push("/logout")}
                />
            </Stack>
            <Stack
                component="main"
                sx={(theme) => ({
                    flex: 1,
                    mx: "auto",
                    width: "100%",
                    maxWidth: 720,
                    px: { xs: 2, sm: 3 },
                    pb: { xs: 2, sm: 3 },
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
