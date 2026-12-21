import { appBrandName, appVersion } from "./brand";
import { ArrowRight01Icon, Settings01Icon } from "@hugeicons/core-free-icons";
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
import {
    LockPolicySettings,
    VaultPasswordSettings,
    VaultPinSettings,
} from "./VaultSecuritySettings";

/**
 * Settings, after the flattening.
 *
 * What used to be here — data sources, export and backup, about, sign out — is
 * now in the header menu on every screen, because making the user open a page
 * to reach entries that were already one click away is the nesting Roye
 * flagged. Nothing is repeated here, and sign-out appears exactly once in the
 * app: in that menu.
 *
 * `/settings` stays as a URL because it is linked and bookmarked, and because
 * the few things that are genuinely preferences rather than destinations need a
 * home: the product line (name and version) and the first-run guide.
 */
const SettingsPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <SettingsShell
            title={t("settings")}
            backTo={backTargetFor("/settings")}
        >
            {/* The vault's own settings sit first: they are what a signed-in
                user looks for on this screen. */}
            <LockPolicySettings />
            <VaultPinSettings />
            <VaultPasswordSettings />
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

export default SettingsPage;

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
