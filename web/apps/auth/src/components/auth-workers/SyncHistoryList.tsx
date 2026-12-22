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
import { CircularProgress, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import { fontSize } from "./design";
import { fullStamp } from "./sync-badges";
import {
    AppButton,
    Card,
    Chip,
    EmptyState,
    InfoHint,
    ListRow,
    Notice,
    SectionHeader,
} from "./ui";

/**
 * The persisted sync history, rendered as a section of the data sources screen.
 *
 * It used to be its own panel behind `/vault?panel=sync`, reached from a second
 * settings row that repeated what the data source row already said. Roye asked
 * for the two to be one page (2026-12-22 17:24), so the list is a section under
 * the sources now, and nothing else draws a second copy of it.
 *
 * Shared across desktop and phone: each row is the app's `ListRow`, so a long
 * source name truncates instead of pushing the page sideways.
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
            <SectionHeader
                title={t("aw_sync_history_title")}
                hint={t("aw_sync_history_hint")}
                end={
                    <AppButton
                        label={t("aw_sync_history_refresh")}
                        size="row"
                        busy={refreshing}
                        disabled={phase == "loading"}
                        onClick={() => void load(false)}
                    />
                }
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

const SyncHistoryRow: React.FC<{
    entry: SyncHistoryEntry;
    last: boolean;
}> = ({ entry, last }) => {
    const failure = entry.failure ? syncFailureCopy(entry.failure) : undefined;
    const sourceType =
        entry.sourceType == "ente" ? t("aw_source_ente") : t("aw_source_kv");
    const at = new Date(entry.at);

    return (
        <ListRow
            last={last}
            title={entry.sourceName}
            description={`${sourceType} · ${t(syncTriggerKey(entry.trigger))}`}
            end={
                <Stack
                    direction="row"
                    sx={{ gap: 0.5, alignItems: "center", flexWrap: "wrap" }}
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
                        component="time"
                        dateTime={at.toISOString()}
                        title={fullStamp(entry.at)}
                        sx={{
                            fontSize: fontSize.micro,
                            fontWeight: 600,
                            color: "text.faint",
                            fontVariantNumeric: "tabular-nums",
                            whiteSpace: "nowrap",
                        }}
                    >
                        {at.toLocaleString()}
                    </Typography>
                    <InfoHint
                        text={t("aw_sync_history_counts", { ...entry.counts })}
                    />
                </Stack>
            }
            actions={
                !entry.ok && failure ? (
                    <Typography
                        role="alert"
                        sx={{
                            fontSize: fontSize.caption,
                            fontWeight: 600,
                            lineHeight: "17px",
                            color: "critical.main",
                            overflowWrap: "anywhere",
                            textAlign: "left",
                        }}
                    >
                        {t(failure.key, failure.params)}{" "}
                        ·{" "}
                        {t("aw_sync_history_counts", { ...entry.counts })}
                    </Typography>
                ) : undefined
            }
        />
    );
};
