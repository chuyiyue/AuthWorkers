import { DatabaseSyncIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import { vaultUnlocked } from "../../services/auth-workers/vault/ui-session";
import React from "react";
import { backTargetFor } from "./navigation";
import { useAdminSession } from "./session";
import { AppButton, Card, DisabledNote, PageShell, SectionHeader } from "./ui";
import { useExportWorkspace, type ExportWorkspace } from "./useExportWorkspace";
import { VaultRecoveryCard } from "./VaultRebuild";
import { WebDavPanel } from "./WebDavPanel";

/**
 * Cloud sync.
 *
 * The remote half of a backup: where it goes, what the target holds, and what
 * the bound sources looked like when it was read. It is its own screen because
 * it is a different act from writing a file — a target to configure, an upload
 * and a fetch to run, and a set of diagnostic readings that belong to the sync
 * rather than to the backup form.
 *
 * Everything the WebDAV panel sends is the same file the backup page builds, so
 * both screens read the sources and the draft through `useExportWorkspace`
 * instead of each keeping its own copy.
 */
const CloudSyncPage: React.FC = () => {
    const { state } = useAdminSession();
    const workspace = useExportWorkspace();

    if (state.status != "signed-in") return <></>;

    const vaultNotReady = workspace.readings.some(
        (reading) => reading.kind == "kv" && reading.status != "ready",
    );

    return (
        <PageShell
            title={t("aw_cloud_sync_title")}
            backTo={backTargetFor("/cloud-sync")}
        >
            {vaultNotReady && (
                <VaultRecoveryCard onRetry={() => void workspace.refresh()} />
            )}

            <Card>
                <Stack sx={{ gap: 1.25 }}>
                    <SectionHeader title={t("aw_cloud_sync_manual_title")} />
                    <Stack
                        direction="row"
                        sx={{ gap: 0.5, alignItems: "center" }}
                    >
                        <Typography
                            sx={{
                                flex: 1,
                                minWidth: 0,
                                typography: "mini",
                                fontWeight: 600,
                                color: "text.muted",
                                fontVariantNumeric: "tabular-nums",
                            }}
                        >
                            {t("aw_export_selection_summary", {
                                total: workspace.summary.total,
                                trashed: workspace.summary.trashed,
                                notSynced: workspace.summary.notSynced,
                                sources: workspace.summary.sources,
                            })}
                        </Typography>
                        <AppButton
                            size="row"
                            label={t("aw_export_refresh")}
                            busy={workspace.reading}
                            onClick={() => void workspace.refresh()}
                        />
                    </Stack>
                </Stack>
            </Card>

            <WebDavPanel
                vaultReady={vaultUnlocked()}
                entries={workspace.entries}
                draft={workspace.draft}
                lastFile={workspace.action.lastFile}
                onUploaded={() => void workspace.refresh()}
            />

            <SourceDiagnostics workspace={workspace} />
        </PageShell>
    );
};

export default CloudSyncPage;

/**
 * What the export core read from each source, with the reason a source could
 * not be read. It is the reading behind both the backup and the upload, so a
 * sync that looks wrong can be traced here rather than guessed at.
 */
const SourceDiagnostics: React.FC<{ workspace: ExportWorkspace }> = ({
    workspace,
}) => (
    <Card>
        <Stack sx={{ gap: 1.25 }}>
            <SectionHeader title={t("aw_cloud_sync_diagnostics_title")} />
            {workspace.readings.length == 0 && workspace.reading && (
                <DisabledNote reason={t("aw_export_loading")} />
            )}
            {workspace.readings.map((reading) => (
                <DiagnosticRow
                    key={reading.sourceId}
                    label={
                        reading.kind == "kv"
                            ? t("aw_export_source_kv")
                            : reading.label
                    }
                    ready={reading.status == "ready"}
                    detail={
                        reading.status == "ready"
                            ? t("aw_export_source_count", {
                                  count: reading.entries.length,
                              })
                            : t("aw_cloud_sync_diagnostic_reason", {
                                  reason: reading.status,
                              })
                    }
                />
            ))}
        </Stack>
    </Card>
);

const DiagnosticRow: React.FC<{
    label: string;
    ready: boolean;
    detail: string;
}> = ({ label, ready, detail }) => (
    <Stack direction="row" sx={{ gap: 1.25, alignItems: "center", minWidth: 0 }}>
        <Box
            aria-hidden
            sx={{
                display: "flex",
                flexShrink: 0,
                color: ready ? "text.muted" : "critical.main",
            }}
        >
            <HugeiconsIcon
                icon={DatabaseSyncIcon}
                size={20}
                strokeWidth={1.8}
            />
        </Box>
        <Stack sx={{ flex: 1, minWidth: 0 }}>
            <Typography noWrap sx={{ typography: "small", fontWeight: "medium" }}>
                {label}
            </Typography>
            <Typography
                sx={{
                    typography: "mini",
                    fontWeight: 500,
                    color: ready ? "text.muted" : "critical.main",
                }}
            >
                {detail}
            </Typography>
        </Stack>
    </Stack>
);
