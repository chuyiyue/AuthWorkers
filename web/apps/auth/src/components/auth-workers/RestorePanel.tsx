import { Upload01Icon } from "@hugeicons/core-free-icons";
import { Box, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React, { useCallback, useMemo, useRef, useState } from "react";
import type {
    ExportEntry,
    ImportPlan,
    ImportStrategy,
    ImportWrite,
} from "../../services/auth-workers/export/types";
import {
    RestorePasswordRequired,
    applyImportPlan,
    localSourceId,
    maxBackupFileBytes,
    previewRestore,
} from "../../services/auth-workers/export/types";
import {
    ActionButton,
    ActionStatusLine,
    FormatRow,
    PasswordField,
    type ActionStatus,
} from "./ExportControls";
import { failureMessage } from "./export-formats";
import type { ExportSourceReading } from "./export-sources";
import { AppButton, Card, DisabledNote, SectionHeader } from "./ui";

/**
 * Restore.
 *
 * The file is read, decrypted and planned entirely in this tab: `previewRestore`
 * runs the core's format detection, AEAD open and import planner on the string
 * the browser gave us, and `applyImportPlan` decides what each row turns into.
 * Only the resulting writes would go to the vault, and they go through the KV
 * line's API, not through anything in this module.
 *
 * The plan is always shown first. An import that silently overwrites a code
 * because its issuer and account matched is indistinguishable from data loss,
 * so the counts, the strategy and the per-row reasons are on screen before the
 * Import button is reachable.
 */
export const RestorePanel: React.FC<{
    readings: readonly ExportSourceReading[];
    entries: readonly ExportEntry[];
    onRefresh: () => void;
}> = ({ readings, entries, onRefresh }) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const [fileName, setFileName] = useState<string>();
    const [content, setContent] = useState<string>();
    const [password, setPassword] = useState("");
    const [status, setStatus] = useState<ActionStatus>({ state: "idle" });
    const [plan, setPlan] = useState<{
        format: string;
        experimental: boolean;
        plan: ImportPlan;
    }>();
    const [strategy, setStrategy] = useState<ImportStrategy>("skip");
    const [destination, setDestination] = useState<string>(localSourceId);
    const [applyStatus, setApplyStatus] = useState<ActionStatus>({
        state: "idle",
    });

    const needsPassword = status.state == "failed" && !!content && !!password;

    const readFile = useCallback(async (file: File) => {
        setPlan(undefined);
        setStatus({ state: "working" });
        if (file.size > maxBackupFileBytes) {
            setStatus({
                state: "failed",
                message:
                    t("aw_restore_failed") + ": " + t("aw_restore_file_16mib"),
            });
            return;
        }
        try {
            const text = await file.text();
            setFileName(file.name);
            setContent(text);
            setStatus({ state: "idle" });
        } catch (error) {
            setStatus({
                state: "failed",
                message: `${t("aw_restore_failed")}: ${failureMessage(error, file.name)}`,
            });
        }
    }, []);

    const preview = useCallback(async () => {
        if (!content) return;
        setPlan(undefined);
        setStatus({ state: "working" });
        try {
            const result = await previewRestore(content, entries, {
                password: password || undefined,
                destinationSourceId: destination,
            });
            setPlan(result);
            setStatus({ state: "idle" });
        } catch (error) {
            if (error instanceof RestorePasswordRequired) {
                setStatus({
                    state: "failed",
                    message: `${t("aw_restore_password_needed")}: ${error.message}`,
                });
                return;
            }
            setStatus({
                state: "failed",
                message: `${t("aw_restore_failed")}: ${failureMessage(
                    error,
                    t("aw_restore_failed"),
                )}`,
            });
        }
    }, [content, destination, entries, password]);

    const writes = useMemo(
        () => (plan ? applyImportPlan(plan.plan, strategy) : []),
        [plan, strategy],
    );

    const apply = useCallback(() => {
        // The vault is the only destination this build can write to. When it is
        // locked the write would fail server-side, so the page refuses first and
        // says which screen unlocks it, instead of losing the plan on an error.
        const vault = readings.find((r) => r.kind == "kv");
        if (vault?.status != "ready") {
            setApplyStatus({
                state: "failed",
                message: t("aw_restore_locked"),
            });
            return;
        }
        setApplyStatus({ state: "working" });
        void (async () => {
            try {
                const result = await applyImportWrites(writes);
                setApplyStatus({
                    state: "success",
                    message: t("aw_restore_success", {
                        created: result.created,
                        updated: result.updated,
                    }),
                });
                setPlan(undefined);
                onRefresh();
            } catch (error) {
                setApplyStatus({
                    state: "failed",
                    message: `${t("aw_restore_apply_failed")}: ${failureMessage(
                        error,
                        t("aw_restore_apply_failed"),
                    )}`,
                });
            }
        })();
    }, [onRefresh, readings, writes]);

    return (
        <Card>
            <Stack sx={{ gap: 1.5 }}>
                <SectionHeader title={t("aw_restore_title")} />
                <Stack sx={{ gap: 1 }}>
                    <Typography sx={{ typography: "small", fontWeight: "medium" }}>
                        {t("aw_restore_file_label")}
                    </Typography>
                    <Stack
                        direction={{ xs: "column", sm: "row" }}
                        sx={{ gap: 1, alignItems: { sm: "center" } }}
                    >
                        <AppButton
                            label={t("aw_restore_file_choose")}
                            startIcon={Upload01Icon}
                            onClick={() => inputRef.current?.click()}
                        />
                        <Typography
                            sx={{
                                typography: "mini",
                                color: "text.muted",
                                overflowWrap: "anywhere",
                                minWidth: 0,
                            }}
                        >
                            {fileName ?? t("aw_restore_file_16mib")}
                        </Typography>
                    </Stack>
                    <Box
                        component="input"
                        ref={inputRef}
                        type="file"
                        accept=".authbackup,.json,.csv,.txt,text/plain,application/json,text/csv"
                        aria-label={t("aw_restore_file_label")}
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void readFile(file);
                        }}
                        sx={{ display: "none" }}
                    />
                </Stack>

                <PasswordField
                    id="restore-password"
                    value={password}
                    onChange={setPassword}
                    label={t("aw_restore_password_label")}
                    autoComplete="off"
                />

                {/* The destination is a step of the restore, not a setting: a
                    file has to land in one of the sources this deployment can
                    write to, and every one of them is offered up front so the
                    choice is made before the preview, not after it. */}
                <Stack sx={{ gap: 0.75 }}>
                    <Typography sx={{ typography: "small", fontWeight: "medium" }}>
                        {t("aw_restore_destination")}
                    </Typography>
                    <DestinationChoices
                        sources={readings}
                        destination={destination}
                        onSelect={setDestination}
                    />
                </Stack>

                <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                    <ActionButton
                        label={t("aw_restore_preview")}
                        status={status}
                        onClick={() => void preview()}
                        disabled={!content}
                        blockedReason={
                            content ? undefined : t("aw_restore_file_choose")
                        }
                    />
                    {plan && (
                        <AppButton
                            label={t("aw_restore_clear")}
                            onClick={() => {
                                setPlan(undefined);
                                setStatus({ state: "idle" });
                            }}
                        />
                    )}
                </Stack>
                <ActionStatusLine status={status} />
                {needsPassword && (
                    <DisabledNote reason={t("aw_restore_password_needed")} />
                )}

                {plan && (
                    <PreviewDetails
                        format={plan.format}
                        plan={plan.plan}
                        strategy={strategy}
                        onStrategy={setStrategy}
                        writes={writes}
                        applyStatus={applyStatus}
                        onApply={apply}
                    />
                )}
            </Stack>
        </Card>
    );
};

/**
 * The sources a restore can land in.
 *
 * A restore writes entries into a source partition, so the target is a real
 * choice, not a constant. Only partitions this build can write to are offered:
 * the local vault is one, and an Ente source is read-only (its own page says
 * so), so it is shown as a source the file came from rather than a place to
 * write into. The list is drawn with the shared `FormatRow`, so a target looks
 * like every other choice on the export screens.
 */
const DestinationChoices: React.FC<{
    sources: readonly ExportSourceReading[];
    destination: string;
    onSelect: (sourceId: string) => void;
}> = ({ sources, destination, onSelect }) => {
    const vault = sources.find((source) => source.sourceId == localSourceId);
    const readOnly = sources.filter(
        (source) => source.sourceId != localSourceId,
    );
    if (!vault || vault.status != "ready")
        return <DisabledNote reason={t("aw_restore_locked")} />;
    return (
        <Stack sx={{ gap: 0.75 }}>
            <Box
                component="fieldset"
                sx={{
                    m: 0,
                    p: 0,
                    border: 0,
                    minWidth: 0,
                    display: "grid",
                    gap: 0.75,
                }}
            >
                <FormatRow
                    name="restore-destination"
                    value={vault.sourceId}
                    checked={destination == vault.sourceId}
                    onSelect={() => onSelect(vault.sourceId)}
                    label={t("aw_export_source_kv")}
                    description={t("aw_export_source_count", {
                        count: vault.entries.length,
                    })}
                />
            </Box>
            {readOnly.length > 0 && (
                <DisabledNote reason={t("aw_restore_destination_readonly")} />
            )}
        </Stack>
    );
};

/** The write itself, owned by the KV line's vault module. */
const applyImportWrites = async (
    writes: readonly ImportWrite[],
): Promise<{ created: number; updated: number }> => {
    const { writeImportPlan } = await import("./export-writes");
    return await writeImportPlan(writes);
};

const PreviewDetails: React.FC<{
    format: string;
    plan: ImportPlan;
    strategy: ImportStrategy;
    onStrategy: (next: ImportStrategy) => void;
    writes: readonly ImportWrite[];
    applyStatus: ActionStatus;
    onApply: () => void;
}> = ({ format, plan, strategy, onStrategy, writes, applyStatus, onApply }) => {
    const trashed = [...plan.additions, ...plan.conflicts].filter(
        (row) => (row.entry.trashedAt ?? null) !== null,
    ).length;
    return (
        <Stack sx={{ gap: 1.5 }}>
            <Box
                sx={{ height: "1px", backgroundColor: "stroke.faint", my: 0.5 }}
            />
            <Stack
                direction="row"
                sx={{ gap: 0.5, alignItems: "center", flexWrap: "wrap" }}
            >
                <Typography sx={{ typography: "small", fontWeight: "medium" }}>
                    {t("aw_restore_format")}: {format}
                </Typography>
            </Stack>
            <Box
                sx={{
                    display: "grid",
                    gridTemplateColumns: {
                        xs: "repeat(2, minmax(0, 1fr))",
                        sm: "repeat(5, minmax(0, 1fr))",
                    },
                    gap: 1,
                }}
            >
                <Metric
                    label={t("aw_restore_summary_additions")}
                    value={plan.additions.length}
                />
                <Metric
                    label={t("aw_restore_summary_conflicts")}
                    value={plan.conflicts.length}
                />
                <Metric
                    label={t("aw_restore_summary_duplicates")}
                    value={plan.duplicates.length}
                />
                <Metric
                    label={t("aw_restore_summary_invalid")}
                    value={plan.invalid.length}
                />
                <Metric
                    label={t("aw_restore_summary_trashed")}
                    value={trashed}
                />
            </Box>

            {plan.conflicts.length > 0 && (
                <Stack sx={{ gap: 1 }}>
                    <Stack
                        direction="row"
                        sx={{ gap: 0.5, alignItems: "center" }}
                    >
                        <Typography sx={{ typography: "small", fontWeight: "medium" }}>
                            {t("aw_restore_strategy_label")}
                        </Typography>
                    </Stack>
                    <Box
                        component="fieldset"
                        sx={{
                            m: 0,
                            p: 0,
                            border: 0,
                            minWidth: 0,
                            display: "grid",
                            gap: 0.75,
                        }}
                    >
                        <FormatRow
                            name="restore-strategy"
                            value="skip"
                            checked={strategy == "skip"}
                            onSelect={() => onStrategy("skip")}
                            label={t("aw_restore_strategy_skip")}
                        />
                        <FormatRow
                            name="restore-strategy"
                            value="overwrite"
                            checked={strategy == "overwrite"}
                            onSelect={() => onStrategy("overwrite")}
                            label={t("aw_restore_strategy_overwrite")}
                        />
                    </Box>
                </Stack>
            )}

            {plan.invalid.length > 0 && (
                <Stack sx={{ gap: 0.5 }}>
                    <Typography sx={{ typography: "mini", fontWeight: "medium" }}>
                        {t("aw_restore_invalid_title")}
                    </Typography>
                    {plan.invalid.slice(0, 5).map((row) => (
                        <Typography
                            key={row.index}
                            sx={{ typography: "mini", color: "text.muted" }}
                        >
                            {t("aw_restore_invalid_row", {
                                index: row.index + 1,
                                reason: row.reason,
                            })}
                        </Typography>
                    ))}
                </Stack>
            )}

            <Stack
                direction="row"
                sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
            >
                <ActionButton
                    primary
                    label={t("aw_restore_apply")}
                    status={applyStatus}
                    onClick={onApply}
                    blockedReason={
                        writes.length ? undefined : t("aw_restore_nothing")
                    }
                />
            </Stack>
            <ActionStatusLine status={applyStatus} />
        </Stack>
    );
};

const Metric: React.FC<{ label: string; value: number }> = ({
    label,
    value,
}) => (
    <Box
        sx={{
            px: 1,
            py: 0.75,
            borderRadius: 1,
            backgroundColor: "fill.faint",
        }}
    >
        <Typography sx={{ fontSize: 17, fontWeight: "medium", lineHeight: "22px" }}>
            {value}
        </Typography>
        <Typography sx={{ typography: "mini", fontWeight: 500, color: "text.muted" }}>
            {label}
        </Typography>
    </Box>
);
