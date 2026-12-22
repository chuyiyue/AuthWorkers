import {
    Alert02Icon,
    CheckmarkCircle02Icon,
    CircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React from "react";
import {
    exportFormatOptions,
    formatIcons,
    formatLabelKey,
    isPlaintextFormat,
    losesPartition,
    needsPassword,
    type ExportFormatID,
} from "./export-formats";
import { entryRows } from "./export-sources";
import {
    ActionButton,
    ActionStatusLine,
    BackupPasswordPanel,
    CheckRow,
    EntrySelectionList,
    FormatCard,
    FormatGrid,
} from "./ExportControls";
import { DataSourceIcon } from "./DataSourceIdentity";
import { backTargetFor } from "./navigation";
import { RestorePanel } from "./RestorePanel";
import { useAdminSession } from "./session";
import { Card, DisabledNote, PageShell, SectionHeader } from "./ui";
import { useExportWorkspace, type ExportWorkspace } from "./useExportWorkspace";
import type { ExportDraft } from "./useExportAction";
import { VaultRecoveryCard } from "./VaultRebuild";

/**
 * Export and backup.
 *
 * Two functions, flat: one card backs up — plaintext formats, `.authbackup`,
 * the Ente encrypted JSON and its disabled flag, the scope and the backup
 * password are steps of that one flow — and one card restores, from the file
 * picker to the preview and the skip/overwrite choice. Nothing is behind an
 * advanced-options fold: the scope is the first step of a backup, not a
 * setting, and a control a user has to open a fold to find is a control the
 * page hides.
 *
 * Sync is not here. WebDAV, the upload and fetch of a remote copy and the
 * source diagnostics live on `/cloud-sync`, one level down from settings, so
 * this page is only about a file the user keeps.
 *
 * Everything on this page happens in the tab: the export core builds the file
 * string, this page hands it to the browser's download machinery, and no
 * Worker request carries an entry, a secret or a password.
 */
const ExportPage: React.FC = () => {
    const { state } = useAdminSession();
    const workspace = useExportWorkspace();

    if (state.status != "signed-in") return <></>;

    const vaultNotReady = workspace.readings.some(
        (reading) => reading.kind == "kv" && reading.status != "ready",
    );

    return (
        <PageShell
            title={t("aw_export_title")}
            backTo={backTargetFor("/export")}
        >
            {vaultNotReady && (
                <VaultRecoveryCard onRetry={() => void workspace.refresh()} />
            )}
            <BackupCard workspace={workspace} />
            <RestorePanel
                readings={workspace.readings}
                entries={workspace.entries}
                onRefresh={() => void workspace.refresh()}
            />
        </PageShell>
    );
};

export default ExportPage;

/**
 * The risk copy is present before the feature is reachable, and it uses the
 * core's own key: `plaintextWarningKey` is exported by the export module so a
 * caller cannot warn with different words than the core documents.
 */
const PlaintextWarning: React.FC = () => (
    <Box
        sx={(theme) => ({
            p: 1.5,
            borderRadius: "12px",
            border: "1px solid",
            borderColor: "stroke.muted",
            backgroundColor: "rgba(247, 144, 9, 0.08)",
            ...theme.applyStyles("dark", {
                backgroundColor: "rgba(247, 144, 9, 0.14)",
            }),
        })}
    >
        <Stack direction="row" sx={{ gap: 1.25, alignItems: "flex-start" }}>
            <Box
                aria-hidden
                sx={{ display: "flex", flexShrink: 0, color: "#b54708" }}
            >
                <HugeiconsIcon icon={Alert02Icon} size={18} strokeWidth={2} />
            </Box>
            <Stack sx={{ gap: 0.25, minWidth: 0 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                    {t("aw_export_plaintext_warning_title")}
                </Typography>
                <Typography
                    sx={{
                        fontSize: 11.5,
                        fontWeight: 500,
                        lineHeight: "16px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {t("authWorkers.export.plaintextWarning")}
                </Typography>
            </Stack>
        </Stack>
    </Box>
);

/**
 * Backup: scope, format, the acknowledgements the format needs, the password
 * and the button, in the order a user takes them.
 */
const BackupCard: React.FC<{ workspace: ExportWorkspace }> = ({
    workspace,
}) => {
    const { readings, draft, patch, entries, summary, capabilities, action } =
        workspace;
    const unreadable = readings.filter((reading) => reading.status != "ready");
    const plaintext = isPlaintextFormat(draft.format);

    return (
        <Card>
            <Stack sx={{ gap: 1.5 }}>
                <SectionHeader
                    title={t("aw_backup_title")}
                    description={t("aw_backup_body")}
                />

                <ScopeSteps
                    readings={readings}
                    draft={draft}
                    patch={patch}
                    entries={entries}
                    summary={summary}
                    unreadable={unreadable}
                />

                <FormatStep
                    format={draft.format}
                    capabilities={capabilities}
                    onFormat={(format) => patch({ format })}
                />

                {plaintext && <PlaintextWarning />}
                {plaintext && (
                    <CheckRow
                        warn
                        checked={draft.acknowledgePlaintext}
                        onChange={(acknowledgePlaintext) =>
                            patch({ acknowledgePlaintext })
                        }
                        label={t("aw_export_plaintext_ack")}
                    />
                )}
                {losesPartition(draft.format, entries) && (
                    <CheckRow
                        warn
                        checked={draft.acknowledgePartitionLoss}
                        onChange={(acknowledgePartitionLoss) =>
                            patch({ acknowledgePartitionLoss })
                        }
                        label={t("aw_export_partition_confirm")}
                    />
                )}
                {needsPassword(draft.format) && (
                    <BackupPasswordPanel
                        password={draft.password}
                        repeat={draft.repeat}
                        onPassword={(password) => patch({ password })}
                        onRepeat={(repeat) => patch({ repeat })}
                    />
                )}

                <Stack
                    direction="row"
                    sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
                >
                    <ActionButton
                        primary
                        label={t(
                            needsPassword(draft.format)
                                ? "aw_backup_action"
                                : "aw_export_run_action",
                        )}
                        status={action.status}
                        onClick={action.run}
                        blockedReason={workspace.block}
                    />
                </Stack>
                <ActionStatusLine status={action.status} />
                {action.lastFile && (
                    <Typography
                        sx={{
                            fontSize: 11.5,
                            color: "text.faint",
                            overflowWrap: "anywhere",
                        }}
                    >
                        {action.lastFile.filename}
                    </Typography>
                )}
            </Stack>
        </Card>
    );
};

/** Scope: the three choices, the source checkboxes and the entry list. */
const ScopeSteps: React.FC<{
    readings: ExportWorkspace["readings"];
    draft: ExportDraft;
    patch: ExportWorkspace["patch"];
    entries: ExportWorkspace["entries"];
    summary: ExportWorkspace["summary"];
    unreadable: ExportWorkspace["readings"];
}> = ({ readings, draft, patch, entries, summary, unreadable }) => (
    <Stack sx={{ gap: 1 }}>
        <SectionHeader title={t("aw_export_scope_title")} />
        <ScopeRow
            name="export-scope"
            value="all"
            current={draft.scopeKind}
            label={t("aw_export_scope_all")}
            onSelect={() => patch({ scopeKind: "all" })}
        />
        <ScopeRow
            name="export-scope"
            value="sources"
            current={draft.scopeKind}
            label={t("aw_export_scope_sources")}
            disabled={readings.length < 2}
            disabledReason={
                readings.length < 2
                    ? t("aw_source_filter_single_reason")
                    : undefined
            }
            onSelect={() => patch({ scopeKind: "sources" })}
        />
        <ScopeRow
            name="export-scope"
            value="selected"
            current={draft.scopeKind}
            label={t("aw_export_scope_selected")}
            onSelect={() => patch({ scopeKind: "selected" })}
        />
        {draft.scopeKind == "sources" && (
            <Stack sx={{ gap: 0.75 }}>
                {readings.map((source) => (
                    <SourceChoice
                        key={source.sourceId}
                        source={source}
                        checked={draft.sourceIds.includes(source.sourceId)}
                        onToggle={(checked) =>
                            patch({
                                sourceIds: checked
                                    ? [...draft.sourceIds, source.sourceId]
                                    : draft.sourceIds.filter(
                                          (id) => id != source.sourceId,
                                      ),
                            })
                        }
                    />
                ))}
            </Stack>
        )}
        {draft.scopeKind == "selected" && (
            <EntrySelectionList
                entries={entryRows(readings, entries)}
                selected={draft.selectedIds}
                onToggle={(id) => {
                    const next = new Set(draft.selectedIds);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    patch({ selectedIds: next });
                }}
                onAll={() =>
                    patch({
                        selectedIds: new Set(
                            readings.flatMap((reading) =>
                                reading.entries.map((entry) => entry.id),
                            ),
                        ),
                    })
                }
                onNone={() => patch({ selectedIds: new Set() })}
            />
        )}
        <Typography
            sx={{
                fontSize: 12,
                fontWeight: 600,
                color: "text.muted",
                fontVariantNumeric: "tabular-nums",
            }}
        >
            {t("aw_export_selection_summary", {
                total: summary.total,
                trashed: summary.trashed,
                notSynced: summary.notSynced,
                sources: summary.sources,
            })}
        </Typography>
        {unreadable.length > 0 && (
            <DisabledNote reason={t("aw_export_sources_failed")} />
        )}
    </Stack>
);

/** Format: every implemented format as a card; the gated one says why it stays off. */
const FormatStep: React.FC<{
    format: ExportFormatID;
    capabilities: ExportWorkspace["capabilities"];
    onFormat: (format: ExportFormatID) => void;
}> = ({ format, capabilities, onFormat }) => (
    <Stack component="fieldset" sx={{ gap: 0.75, m: 0, p: 0, border: 0 }}>
        <SectionHeader title={t("aw_export_format_title")} />
        <FormatGrid>
            {exportFormatOptions.map((option) => {
                const gated =
                    option.capability === "enteOfficialExport" &&
                    !capabilities.enteOfficialExport.enabled;
                return (
                    <FormatCard
                        key={option.id}
                        name="export-format"
                        value={option.id}
                        checked={format == option.id}
                        glyph={formatIcons[option.id]}
                        label={t(formatLabelKey(option.id))}
                        tag={t(
                            option.plaintext
                                ? "aw_export_format_plaintext_tag"
                                : "aw_export_format_encrypted_tag",
                        )}
                        plaintext={option.plaintext}
                        disabled={gated}
                        disabledReason={
                            gated ? t("aw_export_format_awaiting") : undefined
                        }
                        onSelect={() => onFormat(option.id)}
                    />
                );
            })}
        </FormatGrid>
    </Stack>
);

const sourceLabel = (reading: ExportWorkspace["readings"][number]) =>
    reading.kind == "kv" ? t("aw_export_source_kv") : reading.label;

/**
 * One source, as a selectable card: the source's own mark, its name and the
 * number of codes the backup would take from it. The sources are separate
 * partitions, so a backup of "chosen sources" is a set of these cards ticked —
 * which is why the row is a card with a box and not a bare checkbox.
 */
const SourceChoice: React.FC<{
    source: ExportWorkspace["readings"][number];
    checked: boolean;
    onToggle: (checked: boolean) => void;
}> = ({ source, checked, onToggle }) => (
    <Box
        component="label"
        sx={(theme) => ({
            display: "flex",
            alignItems: "center",
            gap: 1.25,
            px: 1.5,
            py: 1,
            borderRadius: "12px",
            border: "1px solid",
            borderColor: checked ? "accent.main" : "stroke.faint",
            backgroundColor: checked
                ? "rgba(150, 16, 214, 0.05)"
                : "background.paper",
            cursor: "pointer",
            ...theme.applyStyles("dark", {
                backgroundColor: checked
                    ? "rgba(199, 108, 255, 0.10)"
                    : "background.paper",
            }),
        })}
    >
        <Box
            component="input"
            type="checkbox"
            checked={checked}
            onChange={(event) => onToggle(event.target.checked)}
            sx={{ display: "none" }}
        />
        <DataSourceIcon source={source.kind} size="list" />
        <Stack sx={{ flex: 1, minWidth: 0, gap: "1px" }}>
            <Typography noWrap sx={{ fontSize: 13.5, fontWeight: 650 }}>
                {sourceLabel(source)}
            </Typography>
            <Typography
                noWrap
                sx={{
                    fontSize: 11.5,
                    fontWeight: 500,
                    color: "text.muted",
                    fontVariantNumeric: "tabular-nums",
                }}
            >
                {source.status == "ready"
                    ? t("aw_export_source_count", {
                          count: source.entries.length,
                      })
                    : source.status}
            </Typography>
        </Stack>
        <Box
            aria-hidden
            sx={{
                display: "flex",
                flexShrink: 0,
                color: checked ? "accent.main" : "stroke.faint",
            }}
        >
            <HugeiconsIcon
                icon={checked ? CheckmarkCircle02Icon : CircleIcon}
                size={18}
                strokeWidth={1.8}
            />
        </Box>
    </Box>
);

/** One row of the single-choice scope group, rendered as a native radio. */
const ScopeRow: React.FC<{
    name: string;
    value: ExportDraft["scopeKind"];
    current: ExportDraft["scopeKind"];
    label: string;
    onSelect: () => void;
    disabled?: boolean;
    disabledReason?: string;
}> = ({ name, value, current, label, onSelect, disabled, disabledReason }) => (
    <Stack sx={{ gap: 0.5 }}>
        <Box
            component="label"
            sx={{
                display: "flex",
                gap: 1.25,
                alignItems: "flex-start",
                cursor: disabled ? "not-allowed" : "pointer",
            }}
        >
            <Box
                component="input"
                type="radio"
                name={name}
                value={value}
                checked={current == value}
                disabled={disabled}
                onChange={onSelect}
                sx={{ m: 0, mt: "2px", flexShrink: 0 }}
            />
            <Stack sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: 650 }}>
                    {label}
                </Typography>
            </Stack>
        </Box>
        {disabledReason && (
            <Box sx={{ pl: 3.5 }}>
                <DisabledNote reason={disabledReason} />
            </Box>
        )}
    </Stack>
);
