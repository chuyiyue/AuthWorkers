import {
    ArrowRight01Icon,
    DatabaseIcon,
    DatabaseRestoreIcon,
    FileDownloadIcon,
    InformationCircleIcon,
    Logout03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, ButtonBase, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { appBrandName, appVersion } from "./brand";
import { DataSourceIcon } from "./DataSourceIdentity";
import { ReadonlyStatusChip } from "./DataSourcePieces";
import { demoReadonlyStatus } from "./demo";
import { AuthWorkersCard, DisabledNote, InfoHint } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";

/**
 * Settings.
 *
 * The vault is the app, so it is the first row and the way back; Ente Cloud is
 * an optional, advanced entry underneath it. Nothing here is a chooser: signing
 * in already lands on the vault, and this screen only exists to reach the
 * maintenance corners (sources, export, about, sign out).
 */
const WelcomePage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <SettingsShell title={t("aw_welcome_title")} backTo="/vault">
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
                <Stack sx={{ gap: 0.25, minWidth: 0 }}>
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
                        {t("aw_welcome_signed_in_as", {
                            username: state.session.username,
                        })}
                    </Typography>
                </Stack>
            </Stack>

            <EntryCard
                source="kv"
                title={t("aw_welcome_vault_title")}
                body={t("aw_welcome_vault_body")}
                bodyHint={t("aw_datasource_kv_hint")}
                onClick={() => void router.push("/vault")}
                action={t("aw_welcome_vault_action")}
            />

            <EntryCard
                source="ente"
                badge={t("aw_entry_ente_advanced")}
                title={t("aw_entry_ente_title")}
                body={t("aw_entry_ente_body")}
                bodyHint={t("aw_datasource_ente_hint")}
                onClick={() => void router.push("/login-ente")}
                action={t("aw_entry_ente_action")}
                status={<ReadonlyStatusChip state={demoReadonlyStatus.state} />}
            />

            <EntryCard
                icon={DatabaseIcon}
                title={t("aw_datasource_title")}
                body={t("aw_settings_datasource_body")}
                onClick={() => void router.push("/data-sources")}
                action={t("aw_welcome_vault_action")}
            />

            <EntryCard
                icon={FileDownloadIcon}
                title={t("aw_export_title")}
                body={t("aw_settings_export_body")}
                onClick={() => void router.push("/export")}
                action={t("aw_welcome_vault_action")}
            />

            <DisabledEntryCard
                icon={DatabaseRestoreIcon}
                title={t("aw_entry_restore_title")}
                body={t("aw_entry_restore_body")}
                reason={t("aw_disabled_phase_v02")}
                action={t("aw_common_coming_soon")}
            />

            <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
                <Stack>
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
                        description={t("aw_welcome_signed_in_as", {
                            username: state.session.username,
                        })}
                        onClick={() => void router.push("/logout")}
                    />
                </Stack>
            </AuthWorkersCard>

            <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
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
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: 12,
                        fontWeight: 500,
                        color: "text.faint",
                    }}
                >
                    {t("aw_sample_data")}
                </Typography>
            </Stack>
        </SettingsShell>
    );
};

export default WelcomePage;

interface EntryCardProps {
    /** Data source mark; omit to draw the generic icon instead. */
    source?: "kv" | "ente";
    icon?: typeof DatabaseIcon;
    title: string;
    body: string;
    /** Only explanations go here; the body stays short. */
    bodyHint?: string;
    action: string;
    onClick: () => void;
    status?: React.ReactNode;
    badge?: string;
}

const EntryCard: React.FC<EntryCardProps> = ({
    source,
    icon,
    title,
    body,
    bodyHint,
    action,
    onClick,
    status,
    badge,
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
        <EntryContents
            {...{ source, icon, title, body, bodyHint, action, status, badge }}
        />
    </ButtonBase>
);

interface DisabledEntryCardProps {
    icon: typeof DatabaseIcon;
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
    source?: "kv" | "ente";
    icon?: typeof DatabaseIcon;
    title: string;
    body: string;
    bodyHint?: string;
    /** Right-aligned action text; a button label when `disabled`. */
    label?: string;
    action?: string;
    status?: React.ReactNode;
    badge?: string;
    disabled?: boolean;
}

const EntryContents: React.FC<EntryContentsProps> = ({
    source,
    icon,
    title,
    body,
    bodyHint,
    label,
    action,
    status,
    badge,
    disabled,
}) => (
    <Stack sx={{ gap: 1.5 }}>
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
            {source ? (
                <DataSourceIcon source={source} active={!disabled} />
            ) : (
                <Box
                    aria-hidden
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 36,
                        height: 36,
                        flexShrink: 0,
                        borderRadius: "10px",
                        color: disabled ? "text.faint" : "accent.main",
                        backgroundColor: disabled
                            ? "fill.faint"
                            : "rgba(150, 16, 214, 0.09)",
                    }}
                >
                    {icon && (
                        <HugeiconsIcon
                            icon={icon}
                            size={19}
                            strokeWidth={1.8}
                        />
                    )}
                </Box>
            )}
            <Stack sx={{ flex: 1, minWidth: 0, gap: 0.5 }}>
                <Stack
                    direction="row"
                    sx={{ gap: 0.5, alignItems: "center", flexWrap: "wrap" }}
                >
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
                    {badge && <AdvancedBadge label={badge} />}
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

const AdvancedBadge: React.FC<{ label: string }> = ({ label }) => (
    <Box
        sx={{
            px: 0.75,
            height: 20,
            display: "flex",
            alignItems: "center",
            borderRadius: "6px",
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: "0.02em",
            textTransform: "uppercase",
            flexShrink: 0,
            color: "text.muted",
            backgroundColor: "fill.faint",
        }}
    >
        {label}
    </Box>
);

const SettingsLink: React.FC<{
    icon: React.ReactNode;
    title: string;
    description: string;
    onClick: () => void;
}> = ({ icon, title, description, onClick }) => (
    <ButtonBase
        onClick={onClick}
        sx={(theme) => ({
            justifyContent: "flex-start",
            gap: 1.5,
            px: 2,
            py: 1.75,
            textAlign: "left",
            color: "text.base",
            "&:hover": { backgroundColor: "fill.faint" },
            "&.Mui-focusVisible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: -2,
            },
            ...theme.applyStyles("dark", { color: "text.base" }),
        })}
    >
        <Box aria-hidden sx={{ display: "flex", color: "text.faint" }}>
            {icon}
        </Box>
        <Stack sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
                {title}
            </Typography>
            <Typography
                sx={{ fontSize: 12, fontWeight: 500, color: "text.muted" }}
            >
                {description}
            </Typography>
        </Stack>
        <Box aria-hidden sx={{ display: "flex", color: "text.faint" }}>
            <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={2} />
        </Box>
    </ButtonBase>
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
