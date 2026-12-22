import { appBrandName, appVersion } from "./brand";
import {
    ArrowRight01Icon,
    DatabaseIcon,
    Delete02Icon,
    FileDownloadIcon,
    InformationCircleIcon,
    Refresh03Icon,
    Settings01Icon,
    ShieldKeyIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { BrandLogo } from "./BrandLogo";
import { backTargetFor } from "./navigation";
import { AuthWorkersCard, InfoHint, SettingsRow } from "./primitives";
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

    const destinations: {
        href: string;
        icon: typeof ShieldKeyIcon;
        title: string;
        body: string;
        hint?: string;
    }[] = [
        {
            href: "/vault",
            icon: ShieldKeyIcon,
            title: t("aw_vault_codes_tab"),
            body: t("aw_settings_vault_body"),
            hint: t("aw_settings_vault_hint"),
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
            hint: t("aw_settings_export_hint"),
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
                    sx={{ gap: 1.5, alignItems: "center", px: 2, py: 1.75 }}
                >
                    <BrandLogo size={28} />
                    <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
                        <Stack
                            direction="row"
                            sx={{ gap: 0.5, alignItems: "center" }}
                        >
                            <Typography
                                component="h2"
                                sx={{ fontSize: 15, fontWeight: 700 }}
                            >
                                {appBrandName}
                            </Typography>
                            <InfoHint
                                text={t("aw_welcome_signed_in_as", {
                                    username: state.session.username,
                                })}
                            />
                        </Stack>
                        <Typography
                            sx={{
                                fontSize: 12,
                                fontWeight: 500,
                                color: "text.muted",
                            }}
                        >
                            {t("aw_about_version", { version: appVersion })}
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
                        <FocusVisibleButton
                            color="secondary"
                            onClick={() => void router.push(destination.href)}
                            aria-label={destination.title}
                            sx={(theme) => ({
                                ...rowSx,
                                "&:hover": {
                                    backgroundColor: "rgba(0, 0, 0, 0.03)",
                                },
                                "&:active": {
                                    backgroundColor: "rgba(0, 0, 0, 0.06)",
                                },
                                "&.Mui-focusVisible": {
                                    outline: "2px solid",
                                    outlineColor: "accent.main",
                                    outlineOffset: -2,
                                },
                                ...theme.applyStyles("dark", {
                                    "&:hover": {
                                        backgroundColor:
                                            "rgba(255, 255, 255, 0.05)",
                                    },
                                    "&:active": {
                                        backgroundColor:
                                            "rgba(255, 255, 255, 0.09)",
                                    },
                                }),
                            })}
                        >
                            <Stack
                                sx={{
                                    display: "flex",
                                    color: "text.muted",
                                    flexShrink: 0,
                                }}
                            >
                                <HugeiconsIcon
                                    icon={destination.icon}
                                    size={19}
                                    strokeWidth={1.8}
                                />
                            </Stack>
                            <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
                                <Stack
                                    direction="row"
                                    sx={{ gap: 0.5, alignItems: "center" }}
                                >
                                    <Typography
                                        sx={{ fontSize: 14, fontWeight: 600 }}
                                    >
                                        {destination.title}
                                    </Typography>
                                    {destination.hint && (
                                        <InfoHint text={destination.hint} />
                                    )}
                                </Stack>
                                <Typography
                                    sx={{
                                        fontSize: 12,
                                        fontWeight: 500,
                                        lineHeight: "18px",
                                        color: "text.muted",
                                        textWrap: "pretty",
                                    }}
                                >
                                    {destination.body}
                                </Typography>
                            </Stack>
                            <Stack
                                sx={{
                                    display: "flex",
                                    color: "text.faint",
                                    flexShrink: 0,
                                }}
                            >
                                <HugeiconsIcon
                                    icon={ArrowRight01Icon}
                                    size={16}
                                    strokeWidth={2}
                                />
                            </Stack>
                        </FocusVisibleButton>
                    </Stack>
                ))}
            </AuthWorkersCard>

            <AuthWorkersCard>
                <SettingsRow
                    title={t("aw_onboarding_title")}
                    description={t("aw_settings_guide_body")}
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
                <HugeiconsIcon
                    icon={Settings01Icon}
                    size={13}
                    strokeWidth={1.8}
                    color="currentColor"
                />
                <Typography
                    sx={{ fontSize: 11.5, fontWeight: 500, color: "text.faint" }}
                >
                    {t("aw_settings_menu_note")}
                </Typography>
            </Stack>
        </SettingsShell>
    );
};

const rowSx = (theme: import("@mui/material").Theme) => ({
    minWidth: 0,
    width: "100%",
    justifyContent: "flex-start",
    alignItems: "center",
    gap: 1.5,
    px: 2,
    py: 1.5,
    borderRadius: 0,
    textAlign: "left",
    textTransform: "none",
    fontSize: 14,
    fontWeight: 600,
    color: "text.base",
    backgroundColor: "transparent",
    ...theme.applyStyles("dark", { color: "text.base" }),
});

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
