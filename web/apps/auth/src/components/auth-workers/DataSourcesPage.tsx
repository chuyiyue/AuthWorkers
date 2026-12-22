import type { VaultStatus } from "@/services/auth-workers/vault/types";
import {
    sourceModeOf,
    type SourceMode,
} from "@/services/auth-workers/vault/types";
import {
    ensureVaultReady,
    getEntries,
    getProviders,
    getUiSettings,
    getVaultDisplayName,
    getVaultStatus,
    isUnlocked,
    mirrorSourceIntoVault,
    setProviderMode,
} from "@/services/auth-workers/vault/ui-session";
import { removeEnteSession } from "@/services/auth-workers/vault/vault-session";
import { Refresh03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useState } from "react";
import { DataSourceEdit } from "./DataSourceEdit";
import { DataSourceIcon } from "./DataSourceIdentity";
import { backTargetFor } from "./navigation";
import { AuthWorkersCard } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";
import { sourceIconSrc } from "./source-icons";
import { SourceModeSelect } from "./SourceModeSelect";
import { SourceSessionToggle } from "./SourceSessionToggle";
import type { SyncSummary } from "./sync-badges";
import {
    InlineSpinner,
    SyncAnimations,
    SyncStatusBubble,
} from "./SyncStatusBubble";
import { VaultRecoveryCard } from "./VaultRebuild";

/**
 * The data source list.
 *
 * One account, one card. Round four drew an Ente account twice: a summary row in
 * the list and a second "connection" card under it for the session switch and
 * the sync actions. On a phone the two filled the screen and read as two
 * sources, which is the confusion Roye reported. The two are one row now:
 *
 * - the mark, the name over the account, and the sync bubble are the summary;
 * - the row's own actions are sync, storing mode, edit and unbind;
 * - the editor and the session switch open under the same row, in the same
 *   card, so nothing is repeated below it;
 * - the vault row uses the identical box and reserves the same action line, so
 *   the two row kinds line up and are the same height even without the same
 *   number of controls.
 */
const DataSourcesPage: React.FC = () => {
    const { state } = useAdminSession();
    const router = useRouter();
    const [revision, setRevision] = useState(0);
    const [editingVault, setEditingVault] = useState(false);
    const [status, setStatus] = useState<VaultStatus | undefined>();
    const [phase, setPhase] = useState<"loading" | "ready" | "recovery">(
        "loading",
    );
    const [notice, setNotice] = useState<
        { tone: "ok" | "error"; text: string } | undefined
    >();

    const refresh = useCallback(() => setRevision((value) => value + 1), []);

    useEffect(() => {
        if (state.status !== "signed-in") return;
        let alive = true;
        void (async () => {
            try {
                const prepared = await ensureVaultReady();
                if (!alive) return;
                // A vault that predates the change needs its one-time password
                // prompt, which belongs on the vault screen. Sending the reader
                // there is the only correct answer here.
                if (prepared.status === "migration") {
                    void router.replace("/vault");
                    return;
                }
                if (prepared.status !== "ok") {
                    setStatus(undefined);
                    setPhase("recovery");
                    return;
                }
                const next = await getVaultStatus().catch(() => undefined);
                if (!alive) return;
                setStatus(
                    next?.initialized && !next.damaged
                        ? next
                        : unlockedStatus(),
                );
                setPhase("ready");
            } catch (e) {
                log.error("Failed to prepare the vault", e);
                if (!alive) return;
                setStatus(undefined);
                setPhase("recovery");
            }
        })();
        return () => {
            alive = false;
        };
    }, [state.status, revision, router]);

    useEffect(() => {
        if (!notice) return;
        const timeout = setTimeout(() => setNotice(undefined), 3000);
        return () => clearTimeout(timeout);
    }, [notice]);

    if (state.status !== "signed-in") return null;

    const unlocked = phase === "ready" && isUnlocked();
    const ready = phase === "ready" && unlocked;
    const settings = getUiSettings();
    const icons = settings.sourceIcons ?? {};
    const enteProviders = ready
        ? getProviders().filter((provider) => provider.type === "ente")
        : [];
    const enteLabel = settings.sourceLabels?.ente?.name;
    const vaultStatus = status ?? (ready ? unlockedStatus() : undefined);

    return (
        <SettingsShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo={backTargetFor("/data-sources")}
        >
            <SyncAnimations />
            {/* One card, one row per source. The editor below a row is taller
                than the row itself, and clipping the card cut it off at the
                save button, so the card does not hide its overflow. */}
            <AuthWorkersCard sx={{ p: 0 }}>
                <DataSourceRow
                    source="kv"
                    name={
                        vaultStatus?.displayName || t("aw_datasource_kv_name")
                    }
                    sub={t("aw_datasource_mode_vault_note")}
                    markSrc={sourceIconSrc(icons.kv)}
                    summary={{
                        state:
                            phase === "loading"
                                ? "syncing"
                                : ready && vaultStatus
                                  ? "synced"
                                  : "failed",
                        count:
                            ready && vaultStatus
                                ? getEntries("kv").length
                                : undefined,
                        at: undefined,
                    }}
                    statusText={
                        phase === "loading"
                            ? t("aw_vault_loading")
                            : !ready
                              ? t("aw_datasource_kv_unreachable")
                              : vaultStatus?.initialized
                                ? undefined
                                : t("aw_datasource_kv_unreachable")
                    }
                    actions={
                        ready ? (
                            <FocusVisibleButton
                                color="secondary"
                                aria-label={t("aw_datasource_edit_title")}
                                onClick={() => setEditingVault((open) => !open)}
                                sx={actionButtonSx}
                            >
                                {t("aw_datasource_edit_title")}
                            </FocusVisibleButton>
                        ) : undefined
                    }
                    editor={
                        editingVault &&
                        ready && (
                            <Box sx={{ pb: 1.25 }}>
                                <DataSourceEdit
                                    source="kv"
                                    name={
                                        vaultStatus?.displayName ||
                                        t("aw_datasource_kv_name")
                                    }
                                    iconId={icons.kv}
                                    onDone={() => setEditingVault(false)}
                                    onSaved={() => {
                                        refresh();
                                        setEditingVault(false);
                                        setNotice({
                                            tone: "ok",
                                            text: t("aw_datasource_edit_saved"),
                                        });
                                    }}
                                />
                            </Box>
                        )
                    }
                />
                {enteProviders.map((provider) => (
                    <EnteRow
                        key={provider.id}
                        id={provider.id}
                        name={
                            settings.sourceLabels?.[provider.id]?.name ||
                            enteLabel ||
                            t("aw_datasource_ente_name")
                        }
                        // The bound account is the line under the name; the
                        // provider's own display name is the email the binding
                        // wrote, so it stays the account even after a rename.
                        sub={
                            provider.displayName ||
                            settings.sourceLabels?.[provider.id]?.note ||
                            t("aw_datasource_ente_account")
                        }
                        markSrc={sourceIconSrc(icons[provider.id])}
                        iconId={icons[provider.id]}
                        mode={sourceModeOf(provider)}
                        lastSyncedAt={provider.lastSyncedAt}
                        onChange={refresh}
                        onNotice={setNotice}
                    />
                ))}
                {ready && !enteProviders.length && (
                    <Stack sx={{ px: 2, py: 2 }}>
                        <Typography sx={subLineSx}>
                            {t("aw_datasource_empty")}
                        </Typography>
                    </Stack>
                )}
            </AuthWorkersCard>

            {ready ? (
                <FocusVisibleButton
                    color="secondary"
                    onClick={() => void router.push("/login-ente")}
                    sx={secondaryButtonSx}
                >
                    {t("aw_datasource_add_title")}
                </FocusVisibleButton>
            ) : phase === "recovery" || (phase === "ready" && !unlocked) ? (
                <VaultRecoveryCard onRetry={refresh} />
            ) : null}
            {notice && (
                <Box
                    role={notice.tone === "error" ? "alert" : "status"}
                    sx={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color:
                            notice.tone === "error"
                                ? "critical.main"
                                : "#12b76a",
                    }}
                >
                    {notice.text}
                </Box>
            )}
        </SettingsShell>
    );
};

export default DataSourcesPage;

interface DataSourceRowProps {
    source: "kv" | "ente";
    /** The line that names the account, on top. */
    name: string;
    /** The account (or what the source stores), under the name. */
    sub: string;
    /** Chosen logo file, when the user picked one of the eight. */
    markSrc?: string;
    summary: SyncSummary;
    /** Extra status line, used when the source itself is unreachable. */
    statusText?: string;
    /** The right-hand action line: the same slot for every row. */
    actions?: React.ReactNode;
    /**
     * The editor for this row: shown under the row's controls, inside the same
     * card. It sits in the row's own box, which is why the row keeps its height
     * and the card grows instead.
     */
    editor?: React.ReactNode;
}

/** The one row shape the list uses, for this deployment's vault and for Ente. */
const DataSourceRow: React.FC<DataSourceRowProps> = ({
    source,
    name,
    sub,
    markSrc,
    summary,
    statusText,
    actions,
    editor,
}) => (
    <Stack
        data-testid="source-row"
        sx={(theme) => ({
            position: "relative",
            px: { xs: 1.5, sm: 2 },
            minHeight: { xs: 72, sm: 56 },
            justifyContent: "center",
            // A border would add its own height to every row but the last,
            // which is exactly how two rows that should match ended a pixel
            // apart. The line is drawn on a pseudo-element, outside layout.
            "&:not(:last-of-type)::after": {
                content: '""',
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                height: "1px",
                backgroundColor: "stroke.faint",
                ...theme.applyStyles("dark", { backgroundColor: "#2b2b2b" }),
            },
        })}
    >
        <Stack
            direction="row"
            sx={{
                flexWrap: { xs: "wrap", sm: "nowrap" },
                alignItems: "center",
                columnGap: { xs: 1, sm: 1.5 },
                rowGap: "2px",
                minWidth: 0,
                py: { xs: 0.75, sm: 1 },
            }}
        >
            <DataSourceIcon source={source} markSrc={markSrc} />
            <Stack sx={{ flex: 1, minWidth: 0, gap: "2px" }}>
                <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 700 }}>
                    {name}
                </Typography>
                <Typography noWrap sx={subLineSx}>
                    {statusText ?? sub}
                </Typography>
            </Stack>
            <SyncStatusBubble summary={summary} />
            {/* On a phone the row actions get their own line; the empty line is
                still drawn for rows without actions so heights stay equal. */}
            <Box
                sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    gap: 0.5,
                    flexShrink: 0,
                    order: { xs: 3, sm: 2 },
                    flexBasis: { xs: "100%", sm: "auto" },
                    minHeight: { xs: 30, sm: 0 },
                }}
            >
                {actions}
            </Box>
        </Stack>
        {editor}
    </Stack>
);

/** One bound Ente source: same row, plus its mode, actions and session switch. */
const EnteRow: React.FC<{
    id: string;
    name: string;
    sub: string;
    markSrc?: string;
    iconId?: string;
    mode: SourceMode;
    lastSyncedAt?: number;
    onChange: () => void;
    onNotice: (notice: { tone: "ok" | "error"; text: string }) => void;
}> = ({
    id,
    name,
    sub,
    markSrc,
    iconId,
    mode,
    lastSyncedAt,
    onChange,
    onNotice,
}) => {
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    // What the row says before anything runs: the last run, if the source has
    // one, which is what the record keeps across devices.
    const [summary, setSummary] = useState<SyncSummary>(() => ({
        state: "synced",
        count: undefined,
        at: lastSyncedAt,
    }));

    useEffect(() => {
        setSummary((current) =>
            current.state == "syncing"
                ? current
                : { ...current, at: lastSyncedAt ?? current.at },
        );
    }, [lastSyncedAt]);

    const changeMode = async (next: SourceMode) => {
        setBusy(true);
        setSummary((current) => ({ ...current, state: "syncing" }));
        try {
            await setProviderMode(id, next);
            // Turning mirroring on copies the source's codes in immediately;
            // the mode is the instruction, so a user should not have to press a
            // second button to see it happen.
            const counts =
                next === "mirror"
                    ? await mirrorSourceIntoVault(id, "manual")
                    : undefined;
            setSummary({
                state: "synced",
                count: counts?.total,
                at: Date.now(),
            });
            onNotice({ tone: "ok", text: t("aw_datasource_mode_saved") });
            onChange();
        } catch (e) {
            log.error("Failed to change source mode", e);
            setSummary((current) => ({ ...current, state: "failed" }));
            onNotice({ tone: "error", text: t("aw_datasource_mode_failed") });
        } finally {
            setBusy(false);
        }
    };

    const syncNow = async () => {
        setBusy(true);
        setSummary((current) => ({ ...current, state: "syncing" }));
        try {
            const counts = await mirrorSourceIntoVault(id, "manual");
            setSummary({
                state: "synced",
                count: counts.total,
                at: Date.now(),
            });
            onNotice({ tone: "ok", text: t("aw_datasource_mirror_saved") });
            onChange();
        } catch (e) {
            log.error("Failed to mirror source", e);
            setSummary((current) => ({ ...current, state: "failed" }));
            onNotice({ tone: "error", text: t("aw_datasource_mode_failed") });
        } finally {
            setBusy(false);
        }
    };

    const unbind = async () => {
        if (!window.confirm(t("aw_vault_unbind_confirm"))) return;
        setBusy(true);
        try {
            await removeEnteSession(id);
            onNotice({ tone: "ok", text: t("aw_vault_unbind_done") });
            onChange();
        } catch (e) {
            log.error("Failed to unbind Ente source", e);
            onNotice({ tone: "error", text: t("aw_vault_sync_vault_error") });
        } finally {
            setBusy(false);
        }
    };

    return (
        <DataSourceRow
            source="ente"
            name={name}
            sub={sub}
            markSrc={markSrc}
            summary={summary}
            actions={
                <>
                    <FocusVisibleButton
                        color="secondary"
                        disabled={busy}
                        onClick={() => void syncNow()}
                        aria-label={t("aw_datasource_mirror_now")}
                        title={t("aw_datasource_mirror_now")}
                        aria-busy={busy}
                        sx={actionButtonSx}
                    >
                        {busy ? (
                            <InlineSpinner size={13} />
                        ) : (
                            <HugeiconsIcon
                                icon={Refresh03Icon}
                                size={13}
                                strokeWidth={2}
                            />
                        )}
                        {t("aw_vault_sync_now")}
                    </FocusVisibleButton>
                    <SourceModeSelect
                        value={mode}
                        disabled={busy}
                        onChange={(next) => void changeMode(next)}
                    />
                    <FocusVisibleButton
                        color="secondary"
                        onClick={() => setEditing((open) => !open)}
                        sx={actionButtonSx}
                    >
                        {t("aw_datasource_edit_title")}
                    </FocusVisibleButton>
                    <FocusVisibleButton
                        color="secondary"
                        disabled={busy}
                        onClick={() => void unbind()}
                        sx={criticalActionButtonSx}
                    >
                        {t("aw_vault_unbind")}
                    </FocusVisibleButton>
                </>
            }
            editor={
                editing && (
                    <Box sx={{ pb: 1.25 }}>
                        <DataSourceEdit
                            source="ente"
                            sourceId={id}
                            name={name}
                            iconId={iconId}
                            onDone={() => setEditing(false)}
                            onSaved={() => {
                                onChange();
                                onNotice({
                                    tone: "ok",
                                    text: t("aw_datasource_edit_saved"),
                                });
                            }}
                        />
                        <SourceSessionToggle id={id} onChange={onChange} />
                    </Box>
                )
            }
        />
    );
};

const subLineSx = {
    fontSize: 11.5,
    fontWeight: 500,
    lineHeight: "16px",
    color: "text.muted",
} as const;

/**
 * The unlocked session already knows the vault is there; a status read that
 * failed or returned a stale uninitialized answer must not paint the vault row
 * as unreachable while the rest of the screen is reading its providers.
 */
function unlockedStatus(): VaultStatus | undefined {
    if (!isUnlocked()) return undefined;
    return {
        initialized: true,
        displayName: getVaultDisplayName() ?? "",
        entryCount: getEntries("kv").length,
        vaultRevision: 0,
        migrated: true,
    };
}

const secondaryButtonSx = (theme: Theme) => ({
    alignSelf: "flex-start",
    minWidth: 0,
    height: 36,
    px: 2,
    borderRadius: "10px",
    fontSize: 13,
    fontWeight: 700,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "#fff",
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: "#212121",
        "&:hover": { backgroundColor: "#2b2b2b" },
    }),
});

const actionButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 30,
    px: 1.1,
    gap: 0.5,
    flexShrink: 0,
    borderRadius: "8px",
    fontSize: 12,
    fontWeight: 600,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "fill.faint",
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-disabled": { color: "text.faint", backgroundColor: "transparent" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 1,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: "#262626",
        "&:hover": { backgroundColor: "#2f2f2f" },
    }),
});

const criticalActionButtonSx = (theme: Theme) => ({
    ...actionButtonSx(theme),
    color: theme.vars.palette.critical.main,
    backgroundColor: "transparent",
    "&:hover": { backgroundColor: "rgba(220, 38, 38, 0.08)" },
    ...theme.applyStyles("dark", {
        backgroundColor: "transparent",
        "&:hover": { backgroundColor: "rgba(248, 113, 113, 0.14)" },
    }),
});
