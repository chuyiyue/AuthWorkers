import {
    syncFailureCopy,
    syncTriggerKey,
    type SyncHistoryEntry,
} from "@/services/auth-workers/sync/history";
import {
    fetchSyncHistory,
    subscribeSyncHistory,
} from "@/services/auth-workers/vault/vault-session";
import {
    AlertCircleIcon,
    CheckmarkCircle02Icon,
    Clock01Icon,
} from "@hugeicons/core-free-icons";
import { Box, CircularProgress, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import { fontSize } from "./design";
import { fullStamp } from "./sync-badges";
import { AppButton, Card, Chip, EmptyState, Notice, SectionHeader } from "./ui";

/**
 * The persisted sync history, rendered as a section of the data sources screen.
 *
 * It used to be its own panel behind `/vault?panel=sync`, reached from a second
 * settings row that repeated what the data source row already said. Roye asked
 * for the two to be one page (2026-12-22 17:24), so the list is a section under
 * the sources now, and nothing else draws a second copy of it.
 *
 * Shared across desktop and phone: a row is two held lines, so a long source
 * name truncates instead of pushing the page sideways.
 */
export const SyncHistorySection: React.FC = () => {
    const [entries, setEntries] = useState<SyncHistoryEntry[]>([]);
    const [phase, setPhase] = useState<"loading" | "ready" | "error">(
        "loading",
    );
    const [refreshing, setRefreshing] = useState(false);

    const load = useCallback(async (initial = false) => {
        if (initial) setPhase("loading");
        else setRefreshing(true);
        try {
            setEntries(await fetchSyncHistory());
            setPhase("ready");
        } catch {
            setPhase("error");
        } finally {
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        let alive = true;
        const run = async (initial: boolean) => {
            if (!alive) return;
            await load(initial);
        };
        void run(true);
        const unsubscribe = subscribeSyncHistory(() => {
            void run(false);
        });
        return () => {
            alive = false;
            unsubscribe();
        };
    }, [load]);

    return (
        <Stack id="sync-history" sx={{ gap: 1, minWidth: 0 }}>
            {/* The refresh control is the section header's own trailing slot:
                it shares the title's line and its 20 px centre, so the button
                and the heading sit on one baseline instead of the button
                hanging under it. */}
            <SectionHeader
                title={t("aw_sync_history_title")}
                end={
                    <Stack sx={{ justifyContent: "center" }}>
                        <AppButton
                            label={t("aw_sync_history_refresh")}
                            size="row"
                            busy={refreshing}
                            disabled={phase == "loading"}
                            onClick={() => void load(false)}
                        />
                    </Stack>
                }
                sx={{ alignItems: "center" }}
            />
            <Card variant="plain">
                {phase == "loading" ? (
                    <Stack
                        role="status"
                        direction="row"
                        sx={{
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 1,
                            py: 3,
                        }}
                    >
                        <CircularProgress
                            size={15}
                            thickness={5}
                            color="inherit"
                            aria-hidden
                        />
                        <Typography
                            sx={{
                                fontSize: fontSize.caption,
                                fontWeight: 500,
                                color: "text.muted",
                            }}
                        >
                            {t("aw_sync_history_loading")}
                        </Typography>
                    </Stack>
                ) : phase == "error" ? (
                    <Stack sx={{ gap: 1.25, p: 1.5 }}>
                        <Notice>{t("aw_sync_history_load_error")}</Notice>
                        <AppButton
                            label={t("aw_retry")}
                            size="row"
                            busy={refreshing}
                            onClick={() => void load(false)}
                            sx={{ alignSelf: "flex-start" }}
                        />
                    </Stack>
                ) : entries.length == 0 ? (
                    <EmptyState
                        compact
                        icon={Clock01Icon}
                        title={t("aw_sync_history_empty")}
                    />
                ) : (
                    entries.map((entry, index) => (
                        <SyncHistoryRow
                            key={entry.id}
                            entry={entry}
                            last={index == entries.length - 1}
                        />
                    ))
                )}
            </Card>
        </Stack>
    );
};

/**
 * One run, on two lines.
 *
 * The source's name and the numbers share the top line, the source's kind, how
 * the run started and what happened (when it failed) share the second, and the
 * time sits on the trailing edge. It used to be the shared `ListRow` at 56 px
 * with a third line for failures and its counters only when a run failed; the
 * numbers are the point of the list, so every row draws them, and the row is
 * held to the height of two lines instead.
 */
const SyncHistoryRow: React.FC<{
    entry: SyncHistoryEntry;
    last: boolean;
}> = ({ entry, last }) => {
    const failure = entry.failure ? syncFailureCopy(entry.failure) : undefined;
    const sourceType =
        entry.sourceType == "ente" ? t("aw_source_ente") : t("aw_source_kv");
    const at = new Date(entry.at);

    return (
        <Box
            data-testid="sync-history-row"
            sx={{
                px: { xs: 1.5, sm: 2 },
                // Tighter than the 56 px row it replaced: the two lines are held
                // to their own heights and the padding is the only slack.
                py: 0.5,
                borderBottom: last ? "none" : "1px solid",
                borderColor: "divider",
            }}
        >
            <Stack
                direction="row"
                sx={{ gap: 1, alignItems: "center", minWidth: 0 }}
            >
                <Typography
                    noWrap
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: fontSize.rowTitle,
                        fontWeight: "medium",
                        lineHeight: "19px",
                    }}
                >
                    {entry.sourceName}
                </Typography>
                <Typography
                    noWrap
                    sx={{
                        flexShrink: 0,
                        fontSize: fontSize.micro,
                        fontWeight: 600,
                        lineHeight: "15px",
                        color: "text.faint",
                        fontVariantNumeric: "tabular-nums",
                    }}
                >
                    {t("aw_sync_history_counts", { ...entry.counts })}
                </Typography>
            </Stack>
            <Stack
                direction="row"
                sx={{
                    gap: 0.75,
                    alignItems: "center",
                    minWidth: 0,
                }}
            >
                <Chip
                    tone={entry.ok ? "success" : "critical"}
                    icon={entry.ok ? CheckmarkCircle02Icon : AlertCircleIcon}
                    label={
                        entry.ok
                            ? t("aw_sync_history_ok")
                            : t("aw_sync_history_failed")
                    }
                />
                <Typography
                    noWrap
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: fontSize.micro,
                        fontWeight: 500,
                        lineHeight: "15px",
                        color: failure ? "critical.main" : "text.muted",
                    }}
                >
                    {failure
                        ? t(failure.key, failure.params)
                        : `${sourceType} · ${t(syncTriggerKey(entry.trigger))}`}
                </Typography>
                <Typography
                    component="time"
                    noWrap
                    dateTime={at.toISOString()}
                    title={fullStamp(entry.at)}
                    sx={{
                        flexShrink: 0,
                        fontSize: fontSize.micro,
                        fontWeight: 600,
                        lineHeight: "15px",
                        color: "text.faint",
                        fontVariantNumeric: "tabular-nums",
                    }}
                >
                    {at.toLocaleString()}
                </Typography>
            </Stack>
        </Box>
    );
};
