import {
    Alert02Icon,
    DatabaseExportIcon,
    FileDownloadIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React from "react";
import {
    AuthWorkersCard,
    DisabledNote,
    InfoHint,
    SectionHeader,
} from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";

/**
 * Export and backup. v0.1 shows the shape of the flow and the risks of a
 * plaintext export, and deliberately does not implement either: a control that
 * produces a file must not exist before the writer that encrypts or clearly
 * warns about it does.
 */
const ExportPage: React.FC = () => {
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <SettingsShell
            title={t("aw_export_title")}
            subtitle={t("aw_export_subtitle")}
            backTo="/welcome"
        >
            <PlaintextWarning />

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SectionHeader
                        title={t("aw_export_scope_title")}
                        description={t("aw_export_scope_body")}
                        hint={t("aw_export_scope_hint")}
                    />
                    <OptionRow
                        icon={
                            <HugeiconsIcon
                                icon={DatabaseExportIcon}
                                size={18}
                            />
                        }
                        title={t("aw_export_scope_all")}
                        description={t("aw_export_scope_all_body")}
                        selected
                    />
                    <OptionRow
                        icon={
                            <HugeiconsIcon
                                icon={DatabaseExportIcon}
                                size={18}
                            />
                        }
                        title={t("aw_export_scope_selected")}
                        description={t("aw_export_scope_selected_body")}
                    />
                    <DisabledNote reason={t("aw_disabled_phase_v02")} />
                </Stack>
            </AuthWorkersCard>

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SectionHeader
                        title={t("aw_export_format_title")}
                        description={t("aw_export_format_body")}
                        hint={t("aw_export_format_hint")}
                    />
                    <OptionRow
                        icon={
                            <HugeiconsIcon icon={FileDownloadIcon} size={18} />
                        }
                        title={t("aw_export_format_encrypted")}
                        description={t("aw_export_format_encrypted_body")}
                    />
                    <OptionRow
                        icon={
                            <HugeiconsIcon icon={FileDownloadIcon} size={18} />
                        }
                        title={t("aw_export_format_plaintext")}
                        description={t("aw_export_format_plaintext_body")}
                    />
                    <DisabledNote reason={t("aw_disabled_phase_v02")} />
                </Stack>
            </AuthWorkersCard>

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SectionHeader title={t("aw_export_run_title")} />
                    <Stack
                        direction="row"
                        sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
                    >
                        <FocusVisibleButton
                            color="secondary"
                            disabled
                            aria-disabled
                            sx={(theme) => ({
                                minWidth: 0,
                                height: 40,
                                px: 2,
                                borderRadius: "12px",
                                fontSize: 13,
                                fontWeight: 700,
                                color: "text.faint",
                                backgroundColor: "fill.faint",
                                "&.Mui-disabled": { color: "text.faint" },
                                ...theme.applyStyles("dark", {
                                    backgroundColor: "#1b1b1b",
                                }),
                            })}
                        >
                            {t("aw_export_run_disabled")}
                        </FocusVisibleButton>
                    </Stack>
                    <DisabledNote reason={t("aw_disabled_phase_v02")} />
                </Stack>
            </AuthWorkersCard>
        </SettingsShell>
    );
};

export default ExportPage;

/**
 * The risk copy is present from the first build, before the feature exists, so
 * that nobody adds the export path without it.
 */
const PlaintextWarning: React.FC = () => (
    <Box
        sx={(theme) => ({
            p: 2,
            borderRadius: "16px",
            border: "1px solid",
            borderColor: "stroke.muted",
            backgroundColor: "rgba(247, 144, 9, 0.08)",
            ...theme.applyStyles("dark", {
                backgroundColor: "rgba(247, 144, 9, 0.14)",
            }),
        })}
    >
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
            <Box
                aria-hidden
                sx={{ display: "flex", flexShrink: 0, color: "#b54708" }}
            >
                <HugeiconsIcon icon={Alert02Icon} size={20} strokeWidth={2} />
            </Box>
            <Stack sx={{ gap: 0.5 }}>
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    <Typography
                        component="h2"
                        sx={{ fontSize: 14, fontWeight: 700 }}
                    >
                        {t("aw_export_plaintext_warning_title")}
                    </Typography>
                    <InfoHint text={t("aw_export_plaintext_warning_hint")} />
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
                    {t("aw_export_plaintext_warning_body")}
                </Typography>
            </Stack>
        </Stack>
    </Box>
);

interface OptionRowProps {
    icon: React.ReactNode;
    title: string;
    description: string;
    /** The default that a real export would preselect. */
    selected?: boolean;
}

/**
 * A single-choice option rendered as a disabled radio row. It stays a real
 * input so the intended semantics are obvious once it is enabled; `disabled`
 * plus the note below the group carries the reason.
 */
const OptionRow: React.FC<OptionRowProps> = ({
    icon,
    title,
    description,
    selected,
}) => (
    <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
        <Box aria-hidden sx={{ display: "flex", color: "text.faint" }}>
            {icon}
        </Box>
        <Stack sx={{ flex: 1, minWidth: 0 }}>
            <Typography
                sx={{ fontSize: 14, fontWeight: 600, color: "text.muted" }}
            >
                {title}
            </Typography>
            <Typography
                sx={{
                    fontSize: 12,
                    fontWeight: 500,
                    lineHeight: "18px",
                    color: "text.faint",
                    textWrap: "pretty",
                }}
            >
                {description}
            </Typography>
        </Stack>
        <Box
            component="input"
            type="radio"
            name={title}
            checked={!!selected}
            disabled
            readOnly
            aria-label={title}
            sx={{ m: 0, flexShrink: 0 }}
        />
    </Stack>
);
