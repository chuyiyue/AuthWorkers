import {
    ArrowRight01Icon,
    CloudIcon,
    DatabaseRestoreIcon,
    DatabaseSync01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, ButtonBase, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { appBrandName, appVersion } from "./brand";
import { ReadonlyStatusChip } from "./DataSourcePieces";
import { demoReadonlyStatus } from "./demo";
import { DisabledNote, InfoHint } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";

/**
 * First screen after signing in. Three entries, only one of them operational in
 * v0.1: binding an Ente data source. The other two stay visible with the phase
 * that will enable them, because a disabled button on its own explains nothing.
 */
const WelcomePage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <SettingsShell title={t("aw_welcome_title")}>
            <Stack
                direction="row"
                sx={{ gap: 1.5, alignItems: "center", flexWrap: "wrap" }}
            >
                <Box
                    component="img"
                    src="/images/app-icons/auth-workers.svg"
                    alt=""
                    draggable={false}
                    sx={{ width: 44, height: 44 }}
                />
                <Stack sx={{ gap: 0.25 }}>
                    <Typography
                        component="p"
                        sx={{ fontSize: 20, fontWeight: 700 }}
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
                        {t("aw_welcome_signed_in_as", {
                            username: state.session.username,
                        })}
                    </Typography>
                </Stack>
            </Stack>

            <EntryCard
                icon={CloudIcon}
                title={t("aw_entry_ente_title")}
                body={t("aw_entry_ente_body")}
                onClick={() => void router.push("/login-ente")}
                action={t("aw_entry_ente_action")}
                status={<ReadonlyStatusChip state={demoReadonlyStatus.state} />}
                footnote={t("aw_sample_data")}
            />
            <DisabledEntryCard
                icon={DatabaseSync01Icon}
                title={t("aw_entry_kv_title")}
                body={t("aw_entry_kv_body")}
                reason={t("aw_disabled_phase_v03")}
                action={t("aw_common_coming_soon")}
            />
            <DisabledEntryCard
                icon={DatabaseRestoreIcon}
                title={t("aw_entry_restore_title")}
                body={t("aw_entry_restore_body")}
                reason={t("aw_disabled_phase_v02")}
                action={t("aw_common_coming_soon")}
            />

            <Typography
                component="p"
                sx={{
                    m: 0,
                    fontSize: 12,
                    fontWeight: 500,
                    color: "text.faint",
                }}
            >
                {t("aw_welcome_version", { version: appVersion })}
            </Typography>
        </SettingsShell>
    );
};

export default WelcomePage;

interface EntryCardProps {
    icon: typeof CloudIcon;
    title: string;
    body: string;
    bodyHint?: string;
    action: string;
    onClick: () => void;
    status?: React.ReactNode;
    footnote?: string;
}

const EntryCard: React.FC<EntryCardProps> = ({
    icon,
    title,
    body,
    bodyHint,
    action,
    onClick,
    status,
    footnote,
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
            "&.Mui-focusVisible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: 2,
            },
            ...theme.applyStyles("dark", {
                backgroundColor: "#212121",
                "&:hover": { backgroundColor: "#282828" },
            }),
        })}
    >
        <EntryContents {...{ icon, title, body, bodyHint, action, status }} />
        {footnote && (
            <Typography
                component="span"
                sx={{
                    display: "block",
                    mt: 1,
                    fontSize: 12,
                    fontWeight: 500,
                    color: "text.faint",
                }}
            >
                {footnote}
            </Typography>
        )}
    </ButtonBase>
);

interface DisabledEntryCardProps {
    icon: typeof CloudIcon;
    title: string;
    body: string;
    reason: string;
    action: string;
}

const DisabledEntryCard: React.FC<DisabledEntryCardProps> = ({
    icon,
    title,
    body,
    reason,
    action,
}) => (
    <Box
        sx={{
            p: 2,
            borderRadius: "16px",
            border: "1px dashed",
            borderColor: "stroke.muted",
        }}
    >
        <EntryContents {...{ icon, title, body }} label={action} disabled />
        <Box sx={{ mt: 1.5 }}>
            <DisabledNote reason={reason} />
        </Box>
    </Box>
);

interface EntryContentsProps {
    icon: typeof CloudIcon;
    title: string;
    body: string;
    bodyHint?: string;
    /** Right-aligned action text; a button label when `disabled`. */
    label?: string;
    action?: string;
    status?: React.ReactNode;
    disabled?: boolean;
}

const EntryContents: React.FC<EntryContentsProps> = ({
    icon,
    title,
    body,
    bodyHint,
    label,
    action,
    status,
    disabled,
}) => (
    <Stack sx={{ gap: 1.5 }}>
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
            <Box
                aria-hidden
                sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 40,
                    height: 40,
                    flexShrink: 0,
                    borderRadius: "12px",
                    color: disabled ? "text.faint" : "accent.main",
                    backgroundColor: disabled
                        ? "fill.faint"
                        : "rgba(150, 16, 214, 0.09)",
                }}
            >
                <HugeiconsIcon icon={icon} size={20} strokeWidth={1.8} />
            </Box>
            <Stack sx={{ flex: 1, minWidth: 0, gap: 0.5 }}>
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    <Typography
                        component="h2"
                        sx={{
                            fontSize: 15,
                            fontWeight: 700,
                            color: disabled ? "text.muted" : "text.base",
                        }}
                    >
                        {title}
                    </Typography>
                    {bodyHint && <InfoHint text={bodyHint} />}
                    {status}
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
        {disabled ? (
            <FocusVisibleButton
                color="secondary"
                disabled
                aria-disabled
                sx={disabledActionSx}
            >
                {label}
            </FocusVisibleButton>
        ) : (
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
        )}
    </Stack>
);

const disabledActionSx = (theme: Theme) => ({
    minWidth: 0,
    height: 32,
    px: 1.5,
    borderRadius: "10px",
    fontSize: 12,
    fontWeight: 700,
    color: "text.faint",
    backgroundColor: "fill.faint",
    "&.Mui-disabled": { color: "text.faint" },
    ...theme.applyStyles("dark", { backgroundColor: "#1b1b1b" }),
});
