import {
    DatabaseIcon,
    FileDownloadIcon,
    InformationCircleIcon,
    Logout03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { AuthWorkersCard } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";
import {
    LockPolicySettings,
    VaultPasswordSettings,
    VaultPinSettings,
} from "./VaultSecuritySettings";

/**
 * Settings hub for the signed-in app. Every destination is reachable from here,
 * so no feature depends on discovering the toolbar.
 */
const SettingsPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <SettingsShell title={t("settings")} backTo="/vault">
            {/* The vault's own settings sit first: they are what a signed-in
                user looks for on this screen. */}
            <LockPolicySettings />
            <VaultPinSettings />
            <VaultPasswordSettings />
            <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
                <Stack>
                    <SettingsLink
                        icon={<HugeiconsIcon icon={DatabaseIcon} size={18} />}
                        title={t("aw_datasource_title")}
                        description={t("aw_settings_datasource_body")}
                        onClick={() => void router.push("/data-sources")}
                    />
                    <SettingsLink
                        icon={
                            <HugeiconsIcon icon={FileDownloadIcon} size={18} />
                        }
                        title={t("aw_export_title")}
                        description={t("aw_settings_export_body")}
                        onClick={() => void router.push("/export")}
                    />
                    <SettingsLink
                        icon={
                            <HugeiconsIcon
                                icon={InformationCircleIcon}
                                size={18}
                            />
                        }
                        title={t("aw_about_title")}
                        description={t("aw_settings_about_body")}
                        onClick={() => void router.push("/about")}
                    />
                    <SettingsLink
                        icon={
                            <HugeiconsIcon
                                icon={Logout03Icon}
                                size={18}
                                strokeWidth={1.8}
                            />
                        }
                        title={t("logout")}
                        description={t("aw_settings_logout_body")}
                        onClick={() => void router.push("/logout")}
                        critical
                    />
                </Stack>
            </AuthWorkersCard>
        </SettingsShell>
    );
};

export default SettingsPage;

interface SettingsLinkProps {
    icon: React.ReactNode;
    title: string;
    description: string;
    onClick: () => void;
    critical?: boolean;
}

const SettingsLink: React.FC<SettingsLinkProps> = ({
    icon,
    title,
    description,
    onClick,
    critical,
}) => (
    <ButtonBase
        onClick={onClick}
        sx={(theme) => ({
            display: "block",
            width: "100%",
            textAlign: "left",
            px: 2,
            py: 1.75,
            "&:hover": { backgroundColor: "#fafafa" },
            "&.Mui-focusVisible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: -2,
            },
            ...theme.applyStyles("dark", {
                "&:hover": { backgroundColor: "#282828" },
            }),
        })}
    >
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
            <Box
                aria-hidden
                sx={{
                    display: "flex",
                    color: critical ? "critical.main" : "text.muted",
                }}
            >
                {icon}
            </Box>
            <Stack sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                    sx={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: critical ? "critical.main" : "text.base",
                    }}
                >
                    {title}
                </Typography>
                <Typography
                    sx={{
                        fontSize: 12,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {description}
                </Typography>
            </Stack>
        </Stack>
    </ButtonBase>
);
