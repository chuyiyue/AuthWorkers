import { ArrowRight01Icon, DatabaseSyncIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { appBrandName } from "./brand";
import { DataSourceIcon } from "./DataSourceIdentity";
import { backTargetFor } from "./navigation";
import { AuthWorkersCard, InfoHint } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";

/**
 * First-run guide at `/welcome`.
 *
 * It is not a step between signing in and the codes: signing in lands on the
 * code list, and this page is only reached deliberately (or by an old link) and
 * explains in one screen where codes come from. Every row leaves either for the
 * home list or for the data source screen, never for settings, so the reader is
 * never parked in a hub with nothing to do.
 */
const OnboardingPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <SettingsShell
            title={t("aw_onboarding_title")}
            backTo={backTargetFor("/welcome")}
        >
            <Stack
                direction="row"
                sx={{ gap: 1.5, alignItems: "center", flexWrap: "wrap" }}
            >
                <Stack sx={{ gap: 0.25 }}>
                    <Typography
                        component="p"
                        sx={{ fontSize: 18, fontWeight: 700 }}
                    >
                        {appBrandName}
                    </Typography>
                    <Typography
                        component="p"
                        sx={{
                            fontSize: 13,
                            fontWeight: 500,
                            color: "text.muted",
                        }}
                    >
                        {t("aw_onboarding_subtitle")}
                    </Typography>
                </Stack>
            </Stack>

            <GuideRow
                source="kv"
                title={t("aw_entry_kv_title")}
                body={t("aw_entry_kv_body")}
                action={t("aw_onboarding_open_vault")}
                onClick={() => void router.push("/vault")}
            />

            <GuideRow
                source="ente"
                title={t("aw_entry_ente_title")}
                body={t("aw_entry_ente_body")}
                hint={t("aw_entry_ente_hint")}
                action={t("aw_entry_ente_action")}
                onClick={() => void router.push("/data-sources")}
            />

            <AuthWorkersCard>
                <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
                    <Box
                        aria-hidden
                        sx={{
                            display: "flex",
                            color: "text.faint",
                            flexShrink: 0,
                        }}
                    >
                        <HugeiconsIcon
                            icon={DatabaseSyncIcon}
                            size={19}
                            strokeWidth={1.8}
                        />
                    </Box>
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
                        {t("aw_onboarding_footnote")}
                    </Typography>
                </Stack>
            </AuthWorkersCard>
        </SettingsShell>
    );
};

export default OnboardingPage;

interface GuideRowProps {
    source: "kv" | "ente";
    title: string;
    body: string;
    /** Only explanations go here; the body stays short. */
    hint?: string;
    action: string;
    onClick: () => void;
}

const GuideRow: React.FC<GuideRowProps> = ({
    source,
    title,
    body,
    hint,
    action,
    onClick,
}) => (
    <ButtonBase
        onClick={onClick}
        sx={(theme) => ({
            display: "block",
            width: "100%",
            textAlign: "left",
            p: 2,
            borderRadius: "16px",
            border: "1px solid",
            borderColor: "stroke.faint",
            backgroundColor: "#fff",
            transition: "background-color 150ms ease-in-out",
            "&:hover": { backgroundColor: "#fafafa" },
            "&:active": { backgroundColor: "#f2f2f2" },
            "&.Mui-focusVisible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: 2,
            },
            ...theme.applyStyles("dark", {
                backgroundColor: "#212121",
                "&:hover": { backgroundColor: "#282828" },
                "&:active": { backgroundColor: "#303030" },
            }),
        })}
    >
        <Stack sx={{ gap: 1.5 }}>
            <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
                <DataSourceIcon source={source} />
                <Stack sx={{ flex: 1, minWidth: 0, gap: 0.5 }}>
                    <Stack
                        direction="row"
                        sx={{ gap: 0.5, alignItems: "center" }}
                    >
                        <Typography
                            component="h2"
                            sx={{ fontSize: 15, fontWeight: 700 }}
                        >
                            {title}
                        </Typography>
                        {hint && <InfoHint text={hint} />}
                    </Stack>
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
                        {body}
                    </Typography>
                </Stack>
            </Stack>
            <Typography
                component="span"
                sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 0.5,
                    fontSize: 13,
                    fontWeight: 700,
                    color: "accent.main",
                }}
            >
                {action}
                <HugeiconsIcon
                    icon={ArrowRight01Icon}
                    size={16}
                    strokeWidth={2}
                />
            </Typography>
        </Stack>
    </ButtonBase>
);
