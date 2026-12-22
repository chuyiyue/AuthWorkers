import { appBrandName, appVersion } from "./brand";
import {
    ArrowRight01Icon,
    Clock01Icon,
    DatabaseIcon,
    Delete02Icon,
    FileDownloadIcon,
    InformationCircleIcon,
    Refresh03Icon,
    Settings01Icon,
    ShieldKeyIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { BrandLogo } from "./BrandLogo";
import { backTargetFor } from "./navigation";
import { AuthWorkersCard, SettingsRow } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";

/**
 * Settings, now the app's only hub.
 *
 * Roye 09:13 moved everything here: 「右上角菜单布局优化，功能折叠进设置页…设置页内
 * 扁平列表不套娃」. So this page is one flat list — data sources, export and
 * backup, about, the guide — each a row that leaves for its screen, with no
 * sections nested inside sections. The header menu keeps only what a menu is
 * for: the code list, this page, and signing out.
 *
 * The vault's own sections are rows here too. They used to sit in the header
 * menu of the vault screen, which made the menu a second list of destinations
 * and left the settings list incomplete; Roye asked for the menu to keep only
 * settings and sign-out, so the sections arrive as `?panel=` on the vault
 * screen and nothing is offered twice.
 *
 * What is *not* here any more is the vault's security section. The vault
 * password, the PIN and the lock timing went with the vault password itself
 * (09:11), so there is nothing left to configure: signing in opens the vault,
 * signing out closes it.
 */
const SettingsPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    // One row per destination: a leading icon, a large title over a small
    // subtitle, and the arrow that marks it as a way out of this screen.
    const destinations: {
        href: string;
        icon: typeof ShieldKeyIcon;
        title: string;
        body: string;
    }[] = [
        {
            href: "/vault",
            icon: ShieldKeyIcon,
            title: t("aw_vault_codes_tab"),
            body: t("aw_settings_vault_body"),
        },
        {
            href: "/vault?panel=trash",
            icon: Delete02Icon,
            title: t("aw_vault_trash"),
            body: t("aw_settings_trash_body"),
        },
        {
            href: "/vault?panel=sync",
            icon: Refresh03Icon,
            title: t("aw_vault_sync_now"),
            body: t("aw_settings_sync_body"),
        },
        {
            href: "/vault?panel=sync#sync-history",
            icon: Clock01Icon,
            title: t("aw_sync_history_title"),
            body: t("aw_settings_sync_history_body"),
        },
        {
            href: "/data-sources",
            icon: DatabaseIcon,
            title: t("aw_datasource_title"),
            body: t("aw_settings_datasources_body"),
        },
        {
            href: "/export",
            icon: FileDownloadIcon,
            title: t("aw_export_title"),
            body: t("aw_settings_export_body"),
        },
        {
            href: "/about",
            icon: InformationCircleIcon,
            title: t("aw_about_title"),
            body: t("aw_settings_about_body"),
        },
    ];

    return (
        <SettingsShell
            title={t("settings")}
            backTo={backTargetFor("/settings")}
        >
            <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
                <Stack
                    direction="row"
                    sx={{ gap: 1.5, alignItems: "center", px: 2, py: 1.25 }}
                >
                    <BrandLogo size={28} />
                    <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
                        <Typography
                            component="h2"
                            sx={{
                                fontSize: 15,
                                fontWeight: 700,
                                lineHeight: "20px",
                            }}
                        >
                            {appBrandName}
                        </Typography>
                        <Typography
                            component="p"
                            sx={{
                                m: 0,
                                fontSize: 12.5,
                                fontWeight: 500,
                                lineHeight: "18px",
                                color: "text.muted",
                                textWrap: "pretty",
                            }}
                        >
                            {t("aw_about_version", { version: appVersion })} ·{" "}
                            {t("aw_welcome_signed_in_as", {
                                username: state.session.username,
                            })}
                        </Typography>
                    </Stack>
                </Stack>
            </AuthWorkersCard>

            {/* One card, one row per destination: the flat list, in the order a
                reader needs it. Every row is a plain button, so keyboard users
                get the same single stop per row as a pointer does. */}
            <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
                {destinations.map((destination, index) => (
                    <Stack
                        key={destination.href}
                        sx={(theme) => ({
                            ...(index > 0 && {
                                borderTop: "1px solid",
                                borderColor: "stroke.faint",
                            }),
                            ...theme.applyStyles("dark", {
                                borderColor: "stroke.faint",
                            }),
                        })}
                    >
                        <SettingsRow
                            icon={destination.icon}
                            title={destination.title}
                            description={destination.body}
                            arrow
                            onClick={() => void router.push(destination.href)}
                        />
                    </Stack>
                ))}
            </AuthWorkersCard>

            <AuthWorkersCard sx={{ px: 2, py: 1.25 }}>
                <SettingsRow
                    title={t("aw_onboarding_title")}
                    end={
                        <FocusVisibleButton
                            color="secondary"
                            onClick={() => void router.push("/welcome?guide=1")}
                            endIcon={
                                <HugeiconsIcon
                                    icon={ArrowRight01Icon}
                                    size={15}
                                    strokeWidth={2}
                                />
                            }
                            sx={secondaryButtonSx}
                        >
                            {t("aw_settings_guide_open")}
                        </FocusVisibleButton>
                    }
                />
            </AuthWorkersCard>

            <Stack
                direction="row"
                sx={{ gap: 0.5, alignItems: "center", px: 0.5 }}
            >
                <Box
                    aria-hidden
                    sx={{ display: "flex", flexShrink: 0, color: "text.faint" }}
                >
                    <HugeiconsIcon
                        icon={Settings01Icon}
                        size={13}
                        strokeWidth={1.8}
                        color="currentColor"
                    />
                </Box>
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        minWidth: 0,
                        fontSize: 11.5,
                        fontWeight: 500,
                        color: "text.faint",
                    }}
                >
                    {t("aw_settings_menu_note")}
                </Typography>
            </Stack>
        </SettingsShell>
    );
};

const secondaryButtonSx = (theme: import("@mui/material").Theme) => ({
    minWidth: 0,
    height: 32,
    px: 1.5,
    flexShrink: 0,
    borderRadius: "8px",
    fontSize: 12.5,
    fontWeight: 600,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "#fff",
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: "#212121",
        "&:hover": { backgroundColor: "#2b2b2b" },
    }),
});

export default SettingsPage;
