import { requestEnteBinding } from "@/services/auth-workers/vault/bind-account";
import type { VaultStatus } from "@/services/auth-workers/vault/types";
import {
    sourceModeOf,
    type SourceMode,
} from "@/services/auth-workers/vault/types";
import {
    getEntries,
    getProviders,
    getUiSettings,
    getVaultStatus,
    isUnlocked,
    mirrorSourceIntoVault,
    setProviderMode,
} from "@/services/auth-workers/vault/ui-session";
import { Refresh03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useState } from "react";
import {
    DataSourceEdit,
    DataSourceEditButton,
    DataSourceUnbindButton,
} from "./DataSourceEdit";
import { DataSourceIcon } from "./DataSourceIdentity";
import { backTargetFor } from "./navigation";
import { AuthWorkersCard } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";
import { sourceIconSrc } from "./source-icons";
import { SourceModeSelect } from "./SourceModeSelect";
import type { SyncSummary } from "./sync-badges";
import {
    InlineSpinner,
    SyncAnimations,
    SyncStatusBubble,
} from "./SyncStatusBubble";
import { VaultSyncControls } from "./VaultSyncControls";

/**
 * The data source list.
 *
 * Every row is the same component with the same box: mark, name over sub-line,
 * a fixed sync bubble, a fixed set of controls. Roye's complaints were that the
 * vault row and the Ente rows were drawn by different code and came out at
 * different sizes, that a row grew when it was edited, and that the sync button
 * changed its own label while it worked. Hence:
 *
 * - one `DataSourceRow`: one line on a desktop, two on a phone, with the action
 *   line reserved even when a row has no actions, so a mixed list always lines
 *   up and a long account name truncates instead of pushing a control offscreen;
 * - the title is the source's name (Ente Auth, or whatever the user called it)
 *   and the line under it is the account or the code count — never the other way
 *   round;
 * - the sync state is a bubble, the button keeps one label and one box and only
 *   shows a spinner inside it while it runs;
 * - controls are icon buttons with an accessible name, so no label has to be
 *   shortened to fit a row.
 */
const DataSourcesPage: React.FC = () => {
    const { state } = useAdminSession();
    const router = useRouter();
    const [revision, setRevision] = useState(0);
    const [editingVault, setEditingVault] = useState(false);
    const [status, setStatus] = useState<VaultStatus>();
    const [notice, setNotice] = useState<
        { tone: "ok" | "error"; text: string } | undefined
    >();

    const refresh = useCallback(() => setRevision((value) => value + 1), []);

    useEffect(() => {
        if (state.status !== "signed-in") return;
        let alive = true;
        void getVaultStatus()
            .then((next) => {
                if (alive) setStatus(next);
            })
            .catch(() => setStatus(undefined));
        return () => {
            alive = false;
        };
    }, [state.status, revision]);

    useEffect(() => {
        if (!notice) return;
        const timeout = setTimeout(() => setNotice(undefined), 3000);
        return () => clearTimeout(timeout);
    }, [notice]);

    if (state.status !== "signed-in") return null;

    const unlocked = isUnlocked();
    const icons = getUiSettings().sourceIcons ?? {};
    const enteProviders = unlocked
        ? getProviders().filter((provider) => provider.type === "ente")
        : [];

    return (
        <SettingsShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo={backTargetFor("/data-sources")}
        >
            <SyncAnimations />
            {/* No `overflow: hidden` here: the editor below a row is taller than
                the row itself, and clipping the card cut it off at the save button. */}
            <AuthWorkersCard sx={{ p: 0 }}>
                <DataSourceRow
                    source="kv"
                    name={status?.displayName || t("aw_datasource_kv_name")}
                    sub={t("aw_datasource_mode_vault_note")}
                    markSrc={sourceIconSrc(icons.kv)}
                    iconId={icons.kv}
                    summary={{
                        state: status === undefined ? "failed" : "synced",
                        count:
                            status === undefined || !unlocked
                                ? undefined
                                : getEntries("kv").length,
                        at: undefined,
                    }}
                    statusText={
                        status === undefined
                            ? t("aw_datasource_kv_unreachable")
                            : !status.initialized
                              ? t("aw_source_kv_uncreated")
                              : unlocked
                                ? undefined
                                : t("aw_datasource_kv_locked")
                    }
                    onEdit={() => setEditingVault((open) => !open)}
                    editor={
                        editingVault && (
                            <Box sx={{ pb: 1.25 }}>
                                <DataSourceEdit
                                    source="kv"
                                    name={
                                        status?.displayName ||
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
                        name={provider.displayName || t("aw_source_ente")}
                        sub={provider.note || t("aw_datasource_ente_account")}
                        markSrc={sourceIconSrc(icons[provider.id])}
                        iconId={icons[provider.id]}
                        mode={sourceModeOf(provider)}
                        lastSyncedAt={provider.lastSyncedAt}
                        onChange={refresh}
                        onNotice={setNotice}
                    />
                ))}
                {unlocked && !enteProviders.length && (
                    <Stack sx={{ px: 2, py: 2 }}>
                        <Typography sx={subLineSx}>
                            {t("aw_datasource_empty")}
                        </Typography>
                    </Stack>
                )}
            </AuthWorkersCard>

            {unlocked ? (
                <>
                    {/* The bound Ente sessions are the account-level half of a
                        data source: which account, whether its sync runs, and
                        what the last run did. The rows above edit what a source
                        *is*; this card edits its connection. */}
                    <VaultSyncControls onChange={refresh} />
                    <FocusVisibleButton
                        color="secondary"
                        onClick={() => {
                            requestEnteBinding();
                            void router.push("/login-ente");
                        }}
                        sx={secondaryButtonSx}
                    >
                        {t("aw_datasource_add_title")}
                    </FocusVisibleButton>
                </>
            ) : (
                <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                    <FocusVisibleButton
                        color="primary"
                        onClick={() => void router.push("/vault")}
                        sx={primaryButtonSx}
                    >
                        {t("aw_vault_unlock_submit")}
                    </FocusVisibleButton>
                    <Typography sx={subLineSx}>
                        {t("aw_datasource_unlock_note")}
                    </Typography>
                </Stack>
            )}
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
    /** The line that names the source. */
    name: string;
    /** The line under it: the account, or what the source stores. */
    sub: string;
    /** Chosen logo file, when the user picked one of the eight. */
    markSrc?: string;
    /** The stored id of that logo, so the editor opens on it. */
    iconId?: string;
    summary: SyncSummary;
    /** Extra status line, used when the source itself is unreachable. */
    statusText?: string;
    /** Right-hand control slot; identical width policy for every row. */
    trailing?: React.ReactNode;
    /**
     * The editor for this row: shown under the row's controls, inside the same
     * card. It sits in the row's own box, which is why the row keeps its height
     * and the card grows instead.
     */
    editor?: React.ReactNode;
    onEdit?: () => void;
}

/** The one row shape the list uses, for this deployment's vault and for Ente. */
const DataSourceRow: React.FC<DataSourceRowProps> = ({
    source,
    name,
    sub,
    markSrc,
    summary,
    statusText,
    trailing,
    editor,
    onEdit,
}) => (
    <Stack
        data-testid="source-row"
        sx={(theme) => ({
            position: "relative",
            px: { xs: 1.5, sm: 2 },
            // Phone rows use two lines (mark, name, status, pen / actions), so
            // they need a little more height than the one-line desktop row. Every
            // row reserves the action line, even the vault row with no actions,
            // so a mixed list still lines up.
            minHeight: { xs: 76, sm: 72 },
            justifyContent: "center",
            // A border would add its own height to every row but the last, which
            // is exactly how two rows that should match ended a pixel apart. The
            // line is drawn on a pseudo-element, outside layout.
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
                py: { xs: 0.5, sm: 1.25 },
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
            {onEdit && (
                <Box
                    sx={{
                        display: "flex",
                        flexShrink: 0,
                        order: { xs: 2, sm: 3 },
                    }}
                >
                    <DataSourceEditButton onClick={onEdit} />
                </Box>
            )}
            {/* On a phone the row actions get their own line; the empty line is
                still drawn for rows without actions so heights stay equal. */}
            <Box
                sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    flexShrink: 0,
                    order: { xs: 3, sm: 2 },
                    flexBasis: { xs: "100%", sm: "auto" },
                    minHeight: { xs: 30, sm: 0 },
                }}
            >
                {trailing}
            </Box>
        </Stack>
        {editor}
    </Stack>
);

/** One bound Ente source: same row, plus its mode control and sync action. */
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
                next === "mirror" ? await mirrorSourceIntoVault(id) : undefined;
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
            const counts = await mirrorSourceIntoVault(id);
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

    return (
        <DataSourceRow
            source="ente"
            name={name}
            sub={sub}
            markSrc={markSrc}
            iconId={iconId}
            summary={summary}
            onEdit={() => setEditing((open) => !open)}
            trailing={
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    <FocusVisibleButton
                        color="secondary"
                        disabled={busy}
                        onClick={() => void syncNow()}
                        aria-label={t("aw_datasource_mirror_now")}
                        title={t("aw_datasource_mirror_now")}
                        aria-busy={busy}
                        sx={iconButtonSx}
                    >
                        {busy ? (
                            <InlineSpinner size={15} />
                        ) : (
                            <HugeiconsIcon
                                icon={Refresh03Icon}
                                size={15}
                                strokeWidth={1.9}
                            />
                        )}
                    </FocusVisibleButton>
                    <SourceModeSelect
                        value={mode}
                        disabled={busy}
                        onChange={(next) => void changeMode(next)}
                    />
                    <DataSourceUnbindButton
                        disabled={busy}
                        onClick={() =>
                            onNotice({
                                tone: "ok",
                                text: t("aw_datasource_unbind_hint"),
                            })
                        }
                    />
                </Stack>
            }
            editor={
                editing && (
                    <Box sx={{ pb: 1.25 }}>
                        <DataSourceEdit
                            source="ente"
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

const primaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 2,
    borderRadius: "10px",
    fontSize: 13,
    fontWeight: 700,
    textTransform: "none",
    color: "#fff",
    backgroundColor: theme.vars.palette.accent.main,
    "&:hover": { filter: "brightness(1.08)" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
});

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

const iconButtonSx = (theme: Theme) => ({
    minWidth: 0,
    width: 30,
    height: 30,
    p: 0,
    flexShrink: 0,
    borderRadius: "8px",
    color: "text.muted",
    backgroundColor: "transparent",
    "&:hover": { backgroundColor: "fill.faint" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 1,
    },
    ...theme.applyStyles("dark", { color: "text.faint" }),
});
