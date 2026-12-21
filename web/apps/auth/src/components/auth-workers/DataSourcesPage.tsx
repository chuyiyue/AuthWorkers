import { Link01Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React from "react";
import type { EnteReadonlyStatus, SyncStatusComponent } from "./contract";
import { DataSourceIcon, ReadonlyStatusChip } from "./DataSourcePieces";
import { demoReadonlyStatus } from "./demo";
import {
    AuthWorkersCard,
    DisabledNote,
    InfoHint,
    SectionHeader,
    SettingsRow,
} from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";

/**
 * Placeholder for the sync status widget. The Ente read-only line provides the
 * real `SyncStatus`; this branch keeps the mount point and its props in place
 * so integration replaces one import. It shows only what the status carries,
 * never secrets.
 */
const PlaceholderSyncStatus: SyncStatusComponent = ({ status }) => (
    <AuthWorkersCard>
        <Stack sx={{ gap: 1.5 }}>
            <SectionHeader
                title={t("aw_datasource_sync_title")}
                hint={t("aw_datasource_sync_hint")}
            />
            <ReadonlyStatusChip state={status.state} />
            <Stack sx={{ gap: 0.5 }}>
                <MetricRow
                    label={t("aw_datasource_synced")}
                    value={String(status.syncedCount)}
                />
                <MetricRow
                    label={t("aw_datasource_failed")}
                    value={String(status.failedCount)}
                />
                <MetricRow
                    label={t("aw_datasource_deleted")}
                    value={String(status.deletedCount)}
                />
                <MetricRow
                    label={t("aw_datasource_last_sync")}
                    value={
                        status.lastSyncAt === null
                            ? t("aw_common_never")
                            : new Date(status.lastSyncAt).toLocaleString()
                    }
                />
            </Stack>
            {status.errorMessage && (
                <Typography
                    role="alert"
                    sx={{ fontSize: 12, color: "critical.main" }}
                >
                    {status.errorMessage}
                </Typography>
            )}
            <Typography
                component="p"
                sx={{ m: 0, fontSize: 12, color: "text.faint" }}
            >
                {t("aw_sample_data")}
            </Typography>
        </Stack>
    </AuthWorkersCard>
);

const MetricRow: React.FC<{ label: string; value: string }> = ({
    label,
    value,
}) => (
    <Stack direction="row" sx={{ justifyContent: "space-between", gap: 2 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 500, color: "text.muted" }}>
            {label}
        </Typography>
        <Typography
            sx={{
                fontSize: 12,
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
            }}
        >
            {value}
        </Typography>
    </Stack>
);

/**
 * Data sources. v0.1 supports exactly one: Ente Cloud, bound read-only. The
 * row is a summary; the actions that do not exist yet are disabled with the
 * reason attached, and editing or deleting a read-only entry is refused here
 * rather than hidden.
 */
const DataSourcesPage: React.FC = () => {
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    const boundStatus: EnteReadonlyStatus = demoReadonlyStatus;
    const SyncStatus = PlaceholderSyncStatus;

    return (
        <SettingsShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo="/welcome"
        >
            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <Stack
                        direction="row"
                        sx={{ gap: 1.5, alignItems: "center" }}
                    >
                        <DataSourceIcon connected />
                        <Stack sx={{ flex: 1, minWidth: 0, gap: 0.5 }}>
                            <Stack
                                direction="row"
                                sx={{ gap: 0.5, alignItems: "center" }}
                            >
                                <Typography
                                    component="h2"
                                    sx={{ fontSize: 15, fontWeight: 700 }}
                                >
                                    {t("aw_datasource_ente_name")}
                                </Typography>
                                <InfoHint text={t("aw_datasource_ente_hint")} />
                            </Stack>
                            <Typography
                                sx={{
                                    fontSize: 12,
                                    fontWeight: 500,
                                    color: "text.muted",
                                }}
                            >
                                {t("aw_datasource_ente_kind")}
                            </Typography>
                        </Stack>
                        <ReadonlyStatusChip state={boundStatus.state} />
                    </Stack>
                    <ReadonlyNote />
                </Stack>
            </AuthWorkersCard>

            {/* SyncStatus mount point: integration swaps the import above. */}
            <SyncStatus status={boundStatus} />

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SectionHeader
                        title={t("aw_datasource_actions_title")}
                        description={t("aw_datasource_actions_body")}
                    />
                    <DataSourceActionRow
                        icon={<HugeiconsIcon icon={Link01Icon} size={18} />}
                        title={t("aw_datasource_export_title")}
                        description={t("aw_datasource_export_body")}
                        reason={t("aw_disabled_phase_v02")}
                    />
                    <DataSourceActionRow
                        icon={
                            <HugeiconsIcon
                                icon={MoreHorizontalIcon}
                                size={18}
                            />
                        }
                        title={t("aw_datasource_unbind_title")}
                        description={t("aw_datasource_unbind_body")}
                        reason={t("aw_datasource_unbind_reason")}
                    />
                </Stack>
            </AuthWorkersCard>

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SettingsRow
                        title={t("aw_datasource_add_title")}
                        description={t("aw_datasource_add_body")}
                    >
                        <DisabledNote reason={t("aw_datasource_add_reason")} />
                    </SettingsRow>
                </Stack>
            </AuthWorkersCard>

            <Typography
                component="p"
                sx={{ m: 0, fontSize: 12, color: "text.faint" }}
            >
                {t("aw_sample_data")}
            </Typography>
        </SettingsShell>
    );
};

export default DataSourcesPage;

const ReadonlyNote: React.FC = () => (
    <Box sx={{ pl: 7 }}>
        <DisabledNote reason={t("aw_datasource_readonly_reason")} />
    </Box>
);

interface DataSourceActionRowProps {
    icon: React.ReactNode;
    title: string;
    description: string;
    reason: string;
}

const DataSourceActionRow: React.FC<DataSourceActionRowProps> = ({
    icon,
    title,
    description,
    reason,
}) => (
    <Stack sx={{ gap: 1 }}>
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
            <Box aria-hidden sx={{ display: "flex", color: "text.faint" }}>
                {icon}
            </Box>
            <Stack sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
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
            <FocusVisibleButton
                color="secondary"
                disabled
                aria-disabled
                sx={(theme) => ({
                    minWidth: 0,
                    height: 32,
                    px: 1.5,
                    borderRadius: "10px",
                    fontSize: 12,
                    fontWeight: 700,
                    color: "text.faint",
                    backgroundColor: "fill.faint",
                    "&.Mui-disabled": { color: "text.faint" },
                    ...theme.applyStyles("dark", {
                        backgroundColor: "#1b1b1b",
                    }),
                })}
            >
                {t("aw_common_coming_soon")}
            </FocusVisibleButton>
        </Stack>
        <Box sx={{ pl: 4 }}>
            <DisabledNote reason={reason} />
        </Box>
    </Stack>
);
