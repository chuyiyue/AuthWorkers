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
    Refresh03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    CircularProgress,
    Stack,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import { AuthWorkersCard, Notice } from "./primitives";

/**
 * Persisted sync history list, rendered inside the sync panel (`/vault?panel=sync`).
 *
 * Shared across desktop and mobile: every flex row wraps cleanly at 390px and
 * long source names break with `overflowWrap: "anywhere"` so nothing pushes the
 * viewport horizontally.
 */
export const SyncHistoryList: React.FC = () => {
    const [entries, setEntries] = useState<SyncHistoryEntry[]>([]);
    const [phase, setPhase] = useState<"loading" | "ready" | "error">(
        "loading",
    );
    const [refreshing, setRefreshing] = useState(false);

    const load = useCallback(async (initial = false) => {
        if (initial) setPhase("loading");
        else setRefreshing(true);
        try {
            const rows = await fetchSyncHistory();
            setEntries(rows);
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

    const busy = phase === "loading" || refreshing;

    return (
        <Box id="sync-history" sx={{ width: "100%", minWidth: 0 }}>
            <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
                <Stack
                    direction="row"
                    sx={(theme) => ({
                        alignItems: "center",
                        gap: 1,
                        px: { xs: 1.5, sm: 2 },
                        py: 1.25,
                        borderBottom: "1px solid",
                        borderColor: "stroke.faint",
                        ...theme.applyStyles("dark", {
                            borderColor: "stroke.faint",
                        }),
                    })}
                >
                    <Box
                        aria-hidden
                        sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            width: 28,
                            height: 28,
                            flexShrink: 0,
                            borderRadius: "8px",
                            color: "accent.main",
                            backgroundColor: "rgba(150, 16, 214, 0.09)",
                        }}
                    >
                        <HugeiconsIcon
                            icon={Clock01Icon}
                            size={16}
                            strokeWidth={1.8}
                        />
                    </Box>
                    <Typography
                        component="h2"
                        sx={{
                            flex: 1,
                            minWidth: 0,
                            fontSize: 15,
                            fontWeight: 700,
                            lineHeight: "20px",
                        }}
                    >
                        {t("aw_sync_history_title")}
                    </Typography>
                    <FocusVisibleButton
                        color="secondary"
                        disabled={busy}
                        aria-busy={busy}
                        onClick={() => void load(false)}
                        sx={refreshButtonSx}
                    >
                        {busy ? (
                            <CircularProgress
                                size={13}
                                thickness={5}
                                color="inherit"
                            />
                        ) : (
                            <HugeiconsIcon
                                icon={Refresh03Icon}
                                size={13}
                                strokeWidth={2}
                            />
                        )}
                        {t("aw_sync_history_refresh")}
                    </FocusVisibleButton>
                </Stack>

                {phase === "loading" ? (
                    <Stack
                        role="status"
                        direction="row"
                        sx={{
                            py: 5,
                            px: 2,
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 1,
                            color: "text.muted",
                        }}
                    >
                        <CircularProgress
                            size={16}
                            thickness={5}
                            color="inherit"
                        />
                        <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                            {t("aw_sync_history_loading")}
                        </Typography>
                    </Stack>
                ) : phase === "error" ? (
                    <Stack sx={{ p: 2, gap: 1.25 }}>
                        <Notice>{t("aw_sync_history_load_error")}</Notice>
                        <Box>
                            <FocusVisibleButton
                                color="secondary"
                                disabled={refreshing}
                                aria-busy={refreshing}
                                onClick={() => void load(false)}
                                sx={refreshButtonSx}
                            >
                                {refreshing && (
                                    <CircularProgress
                                        size={13}
                                        thickness={5}
                                        color="inherit"
                                    />
                                )}
                                {t("aw_retry")}
                            </FocusVisibleButton>
                        </Box>
                    </Stack>
                ) : entries.length === 0 ? (
                    <Typography
                        role="status"
                        sx={{
                            py: 5,
                            px: 2,
                            textAlign: "center",
                            fontSize: 13,
                            fontWeight: 500,
                            color: "text.muted",
                        }}
                    >
                        {t("aw_sync_history_empty")}
                    </Typography>
                ) : (
                    <Stack component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
                        {entries.map((entry, index) => (
                            <SyncHistoryRow
                                key={entry.id}
                                entry={entry}
                                divided={index > 0}
                            />
                        ))}
                    </Stack>
                )}
            </AuthWorkersCard>
        </Box>
    );
};

const SyncHistoryRow: React.FC<{
    entry: SyncHistoryEntry;
    divided: boolean;
}> = ({ entry, divided }) => {
    const failure = entry.failure ? syncFailureCopy(entry.failure) : undefined;
    const sourceTypeLabel =
        entry.sourceType === "ente" ? t("aw_source_ente") : t("aw_source_kv");

    return (
        <Stack
            component="li"
            data-testid="sync-history-row"
            sx={(theme) => ({
                gap: 0.75,
                px: { xs: 1.5, sm: 2 },
                py: 1.5,
                minWidth: 0,
                ...(divided && {
                    borderTop: "1px solid",
                    borderColor: "stroke.faint",
                }),
                ...theme.applyStyles("dark", {
                    borderColor: "stroke.faint",
                }),
            })}
        >
            <Stack
                direction="row"
                sx={{
                    alignItems: { xs: "flex-start", sm: "center" },
                    flexWrap: "wrap",
                    columnGap: 0.75,
                    rowGap: 0.5,
                    minWidth: 0,
                }}
            >
                <Box
                    component="span"
                    sx={(theme) => ({
                        order: 1,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 0.4,
                        px: 0.85,
                        py: 0.25,
                        borderRadius: "999px",
                        fontSize: 11.5,
                        fontWeight: 700,
                        lineHeight: "16px",
                        flexShrink: 0,
                        color: entry.ok ? "#027a48" : "critical.main",
                        backgroundColor: entry.ok
                            ? "rgba(18, 183, 106, 0.12)"
                            : "rgba(220, 38, 38, 0.10)",
                        ...theme.applyStyles("dark", {
                            color: entry.ok ? "#4ade80" : "#f87171",
                            backgroundColor: entry.ok
                                ? "rgba(74, 222, 128, 0.14)"
                                : "rgba(248, 113, 113, 0.16)",
                        }),
                    })}
                >
                    <HugeiconsIcon
                        icon={
                            entry.ok ? CheckmarkCircle02Icon : AlertCircleIcon
                        }
                        size={12.5}
                        strokeWidth={2.2}
                    />
                    {entry.ok
                        ? t("aw_sync_history_ok")
                        : t("aw_sync_history_failed")}
                </Box>
                <Box
                    component="span"
                    sx={(theme) => ({
                        order: { xs: 2, sm: 4 },
                        px: 0.75,
                        py: 0.2,
                        borderRadius: "6px",
                        fontSize: 11,
                        fontWeight: 600,
                        lineHeight: "15px",
                        color: "text.muted",
                        backgroundColor: "fill.faint",
                        flexShrink: 0,
                        ...theme.applyStyles("dark", {
                            backgroundColor: "#2b2b2b",
                        }),
                    })}
                >
                    {t(syncTriggerKey(entry.trigger))}
                </Box>
                <Typography
                    component="time"
                    dateTime={new Date(entry.at).toISOString()}
                    sx={{
                        order: { xs: 3, sm: 5 },
                        ml: "auto",
                        fontSize: 12,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "text.faint",
                        fontVariantNumeric: "tabular-nums",
                        flexShrink: 0,
                    }}
                >
                    {new Date(entry.at).toLocaleString()}
                </Typography>
                <Stack
                    direction="row"
                    sx={{
                        order: { xs: 4, sm: 2 },
                        flexBasis: { xs: "100%", sm: "auto" },
                        alignItems: "baseline",
                        flexWrap: "wrap",
                        columnGap: 0.75,
                        rowGap: 0.25,
                        minWidth: 0,
                    }}
                >
                    <Typography
                        component="span"
                        sx={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            lineHeight: "19px",
                            minWidth: 0,
                            overflowWrap: "anywhere",
                        }}
                    >
                        {entry.sourceName}
                    </Typography>
                    <Typography
                        component="span"
                        sx={{
                            fontSize: 12,
                            fontWeight: 500,
                            lineHeight: "18px",
                            color: "text.muted",
                            flexShrink: 0,
                        }}
                    >
                        {sourceTypeLabel}
                    </Typography>
                </Stack>
            </Stack>

            <Typography
                sx={{
                    fontSize: 12.5,
                    fontWeight: 500,
                    lineHeight: "18px",
                    color: "text.muted",
                    fontVariantNumeric: "tabular-nums",
                    overflowWrap: "anywhere",
                }}
            >
                {t("aw_sync_history_counts", { ...entry.counts })}
            </Typography>

            {!entry.ok && failure && (
                <Typography
                    role="alert"
                    sx={(theme) => ({
                        fontSize: 12.5,
                        fontWeight: 600,
                        lineHeight: "18px",
                        color: "critical.main",
                        overflowWrap: "anywhere",
                        ...theme.applyStyles("dark", {
                            color: "#f87171",
                        }),
                    })}
                >
                    {t(failure.key, failure.params)}
                </Typography>
            )}
        </Stack>
    );
};

const refreshButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 30,
    px: 1.25,
    gap: 0.6,
    flexShrink: 0,
    borderRadius: "8px",
    fontSize: 12,
    fontWeight: 600,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "fill.faint",
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-disabled": { color: "text.faint" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 1,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: "#2b2b2b",
        "&:hover": { backgroundColor: "#363636" },
    }),
});
