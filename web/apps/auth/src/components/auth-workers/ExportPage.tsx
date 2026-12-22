import { Alert02Icon, DatabaseExportIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    exportFormatOptions,
    formatLabelKey,
    isPlaintextFormat,
    loadExportCapabilities,
    losesPartition,
    needsPassword,
    type ExportCapabilities,
} from "./export-formats";
import {
    entryRows,
    readSources,
    scopeSummary,
    type ExportSourceReading,
} from "./export-sources";
import {
    ActionButton,
    ActionStatusLine,
    BackupPasswordPanel,
    CheckRow,
    EntrySelectionList,
    FormatRadioGroup,
    secondaryButtonSx,
} from "./ExportControls";
import { backTargetFor } from "./navigation";
import {
    AuthWorkersCard,
    DisabledNote,
    InfoHint,
    SectionHeader,
} from "./primitives";
import { RestorePanel } from "./RestorePanel";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";
import {
    entriesForDraft,
    exportBlock,
    exportBlockMessage,
    initialExportDraft,
    useExportAction,
    type ExportDraft,
} from "./useExportAction";
import { VaultRecoveryCard } from "./VaultRebuild";
import { WebDavPanel } from "./WebDavPanel";

/**
 * Export and backup.
 *
 * Everything on this page happens in the tab: the export core builds the file
 * string, this page hands it to the browser's download machinery, and no Worker
 * request carries an entry, a secret or a password. The page therefore owns
 * three things and nothing else: the draft (what would be written), the reading
 * of the sources (what is there to write), and the visible result of the last
 * action.
 *
 * When the reading says a source is locked or unreadable, the page says so and
 * leaves the rest usable. It never substitutes an empty list for a failure,
 * because a backup that silently contains nothing is the one outcome a user
 * cannot detect until the day they need it.
 */
const ExportPage: React.FC = () => {
    const { state } = useAdminSession();
    if (state.status != "signed-in") return <></>;
    return (
        <SettingsShell
            title={t("aw_export_title")}
            subtitle={t("aw_export_subtitle")}
            backTo={backTargetFor("/export")}
        >
            <PlaintextWarning />
            <ExportPanel />
        </SettingsShell>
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
            <Stack sx={{ gap: 0.5, minWidth: 0 }}>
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
                    {t("authWorkers.export.plaintextWarning")}
                </Typography>
            </Stack>
        </Stack>
    </Box>
);

/**
 * The page body: sources, scope, format, then the action. The restore and
 * WebDAV panels sit below because they consume what this section produces.
 */
const ExportPanel: React.FC = () => {
    const [readings, setReadings] = useState<readonly ExportSourceReading[]>(
        [],
    );
    const [reading, setReading] = useState(true);
    const [capabilities, setCapabilities] = useState<ExportCapabilities>({
        enteOfficialExport: { enabled: false },
    });
    const [draft, setDraft] = useState<ExportDraft>(initialExportDraft);

    const entries = useMemo(
        () => entriesForDraft(readings, draft),
        [readings, draft],
    );
    const summary = useMemo(() => scopeSummary(entries), [entries]);

    const patch = useCallback(
        (next: Partial<ExportDraft>) =>
            setDraft((current) => ({ ...current, ...next })),
        [],
    );

    const refresh = useCallback(async () => {
        setReading(true);
        try {
            setReadings(await readSources());
        } finally {
            setReading(false);
        }
    }, []);

    useEffect(() => {
        void refresh();
        // The flags are a build property, not state: read once per page load.
        void loadExportCapabilities().then(setCapabilities);
    }, [refresh]);

    const block = exportBlock(draft, entries, capabilities);
    const blockedReason = block ? exportBlockMessage(block) : undefined;
    const exportAction = useExportAction({ draft, entries });
    const unreadable = readings.filter((r) => r.status != "ready");
    const vaultNotReady = readings.some(
        (r) => r.kind == "kv" && r.status != "ready",
    );

    return (
        <>
            {vaultNotReady && (
                <VaultRecoveryCard onRetry={() => void refresh()} />
            )}
            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <Stack
                        direction="row"
                        sx={{
                            gap: 1,
                            alignItems: "flex-start",
                            flexWrap: "wrap",
                        }}
                    >
                        <Box sx={{ flex: 1, minWidth: 200 }}>
                            <SectionHeader
                                title={t("aw_export_sources_title")}
                                hint={t("aw_export_sources_hint")}
                            />
                        </Box>
                        <FocusVisibleButton
                            color="secondary"
                            onClick={() => void refresh()}
                            disabled={reading}
                            aria-busy={reading}
                            startIcon={
                                <HugeiconsIcon
                                    icon={DatabaseExportIcon}
                                    size={15}
                                    strokeWidth={1.8}
                                />
                            }
                            sx={secondaryButtonSx}
                        >
                            {reading
                                ? t("aw_export_refreshing")
                                : t("aw_export_refresh")}
                        </FocusVisibleButton>
                    </Stack>
                    {readings.length == 0 && reading && (
                        <DisabledNote reason={t("aw_export_loading")} />
                    )}
                    {readings.map((source) => (
                        <SourceRow
                            key={source.sourceId}
                            reading={source}
                            onToggle={() =>
                                patch({
                                    sourceIds: draft.sourceIds.includes(
                                        source.sourceId,
                                    )
                                        ? draft.sourceIds.filter(
                                              (id) => id != source.sourceId,
                                          )
                                        : [...draft.sourceIds, source.sourceId],
                                })
                            }
                        />
                    ))}
                    {unreadable.length > 0 && (
                        <DisabledNote reason={t("aw_export_sources_failed")} />
                    )}
                </Stack>
            </AuthWorkersCard>

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SectionHeader
                        title={t("aw_export_scope_title")}
                        hint={t("aw_export_scope_hint")}
                    />
                    <ScopeRow
                        name="export-scope"
                        value="all"
                        current={draft.scopeKind}
                        label={t("aw_export_scope_all")}
                        description={t("aw_export_scope_all_body")}
                        onSelect={() => patch({ scopeKind: "all" })}
                    />
                    <ScopeRow
                        name="export-scope"
                        value="sources"
                        current={draft.scopeKind}
                        label={t("aw_export_scope_sources")}
                        description={t("aw_export_scope_sources_body")}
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
                        description={t("aw_export_scope_selected_body")}
                        onSelect={() => patch({ scopeKind: "selected" })}
                    />
                    {draft.scopeKind == "sources" && (
                        <Stack sx={{ gap: 0.5, pl: 3.5 }}>
                            {readings.map((source) => (
                                <CheckRow
                                    key={source.sourceId}
                                    checked={draft.sourceIds.includes(
                                        source.sourceId,
                                    )}
                                    onChange={(checked) =>
                                        patch({
                                            sourceIds: checked
                                                ? [
                                                      ...draft.sourceIds,
                                                      source.sourceId,
                                                  ]
                                                : draft.sourceIds.filter(
                                                      (id) =>
                                                          id != source.sourceId,
                                                  ),
                                        })
                                    }
                                    label={sourceLabel(source)}
                                />
                            ))}
                        </Stack>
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
                                        readings.flatMap((r) =>
                                            r.entries.map((e) => e.id),
                                        ),
                                    ),
                                })
                            }
                            onNone={() => patch({ selectedIds: new Set() })}
                        />
                    )}
                </Stack>
            </AuthWorkersCard>

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SectionHeader
                        title={t("aw_export_format_title")}
                        hint={t("aw_export_format_hint")}
                    />
                    <FormatRadioGroup
                        options={exportFormatOptions}
                        value={draft.format}
                        onChange={(id) => patch({ format: id })}
                        gatedReason={(option) =>
                            option.capability == "enteOfficialExport" &&
                            !capabilities.enteOfficialExport.enabled
                                ? t("aw_export_format_awaiting")
                                : undefined
                        }
                    />
                    {!capabilities.enteOfficialExport.enabled && (
                        <Stack sx={{ gap: 0.5 }}>
                            <Typography
                                sx={{ fontSize: 12.5, fontWeight: 700 }}
                            >
                                {t("aw_export_format_gated_title")}
                            </Typography>
                            <DisabledNote
                                reason={
                                    capabilities.enteOfficialExport.reason ??
                                    t("aw_export_format_gated_body")
                                }
                            />
                        </Stack>
                    )}
                    {needsPassword(draft.format) && (
                        <BackupPasswordPanel
                            password={draft.password}
                            repeat={draft.repeat}
                            onPassword={(password) => patch({ password })}
                            onRepeat={(repeat) => patch({ repeat })}
                        />
                    )}
                    {isPlaintextFormat(draft.format) && (
                        <CheckRow
                            warn
                            checked={draft.acknowledgePlaintext}
                            onChange={(acknowledgePlaintext) =>
                                patch({ acknowledgePlaintext })
                            }
                            label={t("aw_export_plaintext_confirm")}
                        />
                    )}
                    {losesPartition(draft.format, entries) && (
                        <Stack sx={{ gap: 0.75 }}>
                            <DisabledNote
                                reason={t("aw_export_partition_reason")}
                            />
                            <CheckRow
                                warn
                                checked={draft.acknowledgePartitionLoss}
                                onChange={(acknowledgePartitionLoss) =>
                                    patch({ acknowledgePartitionLoss })
                                }
                                label={t("aw_export_partition_confirm")}
                            />
                        </Stack>
                    )}
                </Stack>
            </AuthWorkersCard>

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.25 }}>
                    <SectionHeader
                        title={t("aw_export_run_title")}
                        hint={t("aw_export_entries_hint")}
                    />
                    <Stack
                        direction="row"
                        sx={{
                            gap: 1.5,
                            alignItems: "center",
                            flexWrap: "wrap",
                        }}
                    >
                        <ActionButton
                            primary
                            label={t("aw_export_run_action")}
                            workingLabel={t("aw_export_run_working")}
                            status={exportAction.status}
                            onClick={exportAction.run}
                            blockedReason={blockedReason}
                        />
                        <Typography
                            sx={{
                                fontSize: 12,
                                color: "text.muted",
                                flex: 1,
                                minWidth: 160,
                            }}
                        >
                            {t(`${formatLabelKey(draft.format)}_body`)}
                        </Typography>
                    </Stack>
                    <ActionStatusLine
                        status={
                            blockedReason && exportAction.status.state == "idle"
                                ? { state: "disabled", message: blockedReason }
                                : exportAction.status
                        }
                    />
                    {exportAction.lastFile && (
                        <Typography
                            sx={{
                                fontSize: 11.5,
                                color: "text.faint",
                                overflowWrap: "anywhere",
                            }}
                        >
                            {exportAction.lastFile.filename}
                        </Typography>
                    )}
                </Stack>
            </AuthWorkersCard>

            <RestorePanel
                readings={readings}
                entries={entries}
                onRefresh={() => void refresh()}
            />
            <WebDavPanel
                entries={entries}
                draft={draft}
                lastFile={exportAction.lastFile}
            />
        </>
    );
};

/** One source row: what it is, how much it holds, and why it is unreadable. */
const SourceRow: React.FC<{
    reading: ExportSourceReading;
    onToggle: () => void;
}> = ({ reading }) => {
    const ready = reading.status == "ready";
    const trashed = reading.entries.filter(
        (entry) => (entry.trashedAt ?? null) !== null,
    ).length;
    return (
        <Stack
            direction="row"
            sx={{ gap: 1.25, alignItems: "flex-start", minWidth: 0 }}
        >
            <Box
                aria-hidden
                sx={{
                    display: "flex",
                    mt: "2px",
                    color: "text.muted",
                    flexShrink: 0,
                }}
            >
                <HugeiconsIcon
                    icon={DatabaseExportIcon}
                    size={16}
                    strokeWidth={1.8}
                />
            </Box>
            <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: 650 }}>
                    {sourceLabel(reading)}
                </Typography>
                <Typography
                    sx={{
                        fontSize: 11.5,
                        fontWeight: 500,
                        color: ready ? "text.muted" : "text.faint",
                        textWrap: "pretty",
                    }}
                >
                    {ready
                        ? [
                              t("aw_export_source_count", {
                                  count: reading.entries.length,
                              }),
                              trashed
                                  ? t("aw_export_source_trashed", {
                                        count: trashed,
                                    })
                                  : undefined,
                          ]
                              .filter(Boolean)
                              .join(" · ")
                        : sourceReason(reading)}
                </Typography>
            </Stack>
        </Stack>
    );
};

const sourceLabel = (reading: ExportSourceReading) =>
    reading.kind == "kv" ? t("aw_export_source_kv") : reading.label;

const sourceReason = (reading: ExportSourceReading) => {
    switch (reading.reason) {
        case "vault-locked":
            return t("aw_export_source_locked");
        case "vault-unavailable":
            return t("aw_export_source_unavailable");
        case "ente-read-disabled":
            return t("aw_export_source_unavailable");
        case "ente-read-unavailable":
        case "ente-read-failed":
            return t("aw_export_source_error");
        default:
            return reading.status == "error"
                ? t("aw_export_source_error")
                : t("aw_export_source_unbound");
    }
};

/** One row of the single-choice scope group, rendered as a native radio. */
const ScopeRow: React.FC<{
    name: string;
    value: ExportDraft["scopeKind"];
    current: ExportDraft["scopeKind"];
    label: string;
    description: string;
    onSelect: () => void;
    disabled?: boolean;
    disabledReason?: string;
}> = ({
    name,
    value,
    current,
    label,
    description,
    onSelect,
    disabled,
    disabledReason,
}) => (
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
                <Typography
                    sx={{
                        fontSize: 12,
                        fontWeight: 500,
                        lineHeight: "17px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {description}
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
