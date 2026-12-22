import type { VaultStatus } from "@/services/auth-workers/vault/types";
import { sourceModeOf, type SourceMode } from "@/services/auth-workers/vault/types";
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
import {
    Add01Icon,
    DatabaseIcon,
    PencilEdit02Icon,
    Refresh01Icon,
} from "@hugeicons/core-free-icons";
import { Box, Stack } from "@mui/material";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useState } from "react";
import { DataSourceEdit } from "./DataSourceEdit";
import { DataSourceIcon } from "./DataSourceIdentity";
import { backTargetFor } from "./navigation";
import { useAdminSession } from "./session";
import { SourceSessionToggle } from "./SourceSessionToggle";
import { sourceIconSrc } from "./source-icons";
import {
    syncChipLabel,
    type SyncBubbleState,
    type SyncSummary,
} from "./sync-badges";
import { SyncHistorySection } from "./SyncHistoryList";
import {
    AppButton,
    buttonSx,
    Card,
    Chip,
    ChoiceMenu,
    DownChevron,
    EmptyState,
    Footnote,
    ListRow,
    MotionKeyframes,
    Notice,
    PageShell,
    SectionHeader,
} from "./ui";
import { VaultRecoveryCard } from "./VaultRebuild";

/**
 * Data sources: every bound account, its state, and what it has synced.
 *
 * One account, one row. Round four drew an Ente account twice — a summary row
 * and a second "connection" card under it — which read as two sources on a
 * phone. The editor and the session switch now open under the same row, inside
 * the same card.
 *
 * Roye 2026-12-22 17:24: the sync history lives here too. The page is two
 * sections — sources above, history below — instead of two settings rows that
 * opened two panels of the same thing. Every row is the shared `ListRow`, so the
 * state sits as a bubble on the row's own line, the actions wrap under it on a
 * phone, and nothing is a bare string of status text.
 *
 * Nothing here mirrors the old `/vault?panel=sync` screen: its controls were a
 * second copy of this page's rows and are gone (`VaultSyncControls`,
 * `SourceModeControl`).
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
                // prompt, which belongs on the vault screen.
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

    const vaultSummary: SyncSummary = {
        state:
            phase === "loading"
                ? "syncing"
                : ready && vaultStatus
                  ? "synced"
                  : "failed",
        count:
            ready && vaultStatus ? getEntries("kv").length : undefined,
    };

    return (
        <PageShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo={backTargetFor("/data-sources")}
        >
            <MotionKeyframes />

            <SectionHeader
                title={t("aw_datasource_accounts_title")}
                description={t("aw_datasource_accounts_body")}
                end={
                    ready ? (
                        <AppButton
                            label={t("aw_datasource_add_title")}
                            size="row"
                            startIcon={Add01Icon}
                            onClick={() => void router.push("/login-ente")}
                        />
                    ) : undefined
                }
            />

            <Card variant="plain">
                <ListRow
                    title={
                        vaultStatus?.displayName || t("aw_datasource_kv_name")
                    }
                    description={
                        phase === "loading"
                            ? t("aw_vault_loading")
                            : !ready || !vaultStatus?.initialized
                              ? t("aw_datasource_kv_unreachable")
                              : t("aw_datasource_mode_vault_note")
                    }
                    leading={<DataSourceIcon source="kv" markSrc={sourceIconSrc(icons.kv)} />}
                    end={
                        <Chip
                            tone={chipTone(vaultSummary.state)}
                            dot
                            pulse={vaultSummary.state == "syncing"}
                            label={syncChipLabel(vaultSummary)}
                            title={t("aw_datasource_mode_vault_note")}
                        />
                    }
                    actions={
                        ready ? (
                            <AppButton
                                label={t("aw_datasource_edit_title")}
                                size="row"
                                startIcon={PencilEdit02Icon}
                                onClick={() => setEditingVault((open) => !open)}
                            />
                        ) : undefined
                    }
                    last={!enteProviders.length && !ready}
                >
                    {editingVault && ready && (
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
                    )}
                </ListRow>
                {enteProviders.map((provider, index) => (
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
                        last={
                            index == enteProviders.length - 1 &&
                            !(ready && !enteProviders.length)
                        }
                        onChange={refresh}
                        onNotice={setNotice}
                    />
                ))}
                {ready && !enteProviders.length && (
                    <EmptyState
                        icon={DatabaseIcon}
                        title={t("aw_datasource_empty")}
                        body={t("aw_datasource_empty_body")}
                        action={
                            <AppButton
                                label={t("aw_datasource_add_action")}
                                tone="primary"
                                startIcon={Add01Icon}
                                onClick={() => void router.push("/login-ente")}
                            />
                        }
                    />
                )}
            </Card>

            {phase === "recovery" || (phase === "ready" && !unlocked) ? (
                <VaultRecoveryCard onRetry={refresh} />
            ) : null}

            {notice && (
                <Notice>
                    <Stack
                        component="span"
                        direction="row"
                        sx={{ justifyContent: "space-between", gap: 1 }}
                        role={notice.tone === "error" ? "alert" : "status"}
                    >
                        <span>{notice.text}</span>
                    </Stack>
                </Notice>
            )}

            <SyncHistorySection />

            <Footnote>{t("aw_datasource_footnote")}</Footnote>
        </PageShell>
    );
};

export default DataSourcesPage;

const chipTone = (state: SyncBubbleState) =>
    state == "synced" ? "success" : state == "syncing" ? "warning" : "critical";

interface EnteRowProps {
    id: string;
    name: string;
    sub: string;
    markSrc?: string;
    iconId?: string;
    mode: SourceMode;
    lastSyncedAt?: number;
    last: boolean;
    onChange: () => void;
    onNotice: (notice: { tone: "ok" | "error"; text: string }) => void;
}

/** One bound Ente source: the same row, plus its mode, actions and session
 * switch. */
const EnteRow: React.FC<EnteRowProps> = ({
    id,
    name,
    sub,
    markSrc,
    iconId,
    mode,
    lastSyncedAt,
    last,
    onChange,
    onNotice,
}) => {
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    // What the row says before anything runs: the last run, if the source has
    // one, which is what the record keeps across devices.
    const [summary, setSummary] = useState<SyncSummary>(() => ({
        state: "synced",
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
        if (next === mode) return;
        setBusy(true);
        setSummary((current) => ({ ...current, state: "syncing" }));
        try {
            await setProviderMode(id, next);
            // Turning mirroring on copies the source's codes in immediately; the
            // mode is the instruction, so a user should not have to press a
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

    const modeLabel = (next: SourceMode) =>
        next == "display"
            ? t("aw_datasource_mode_display")
            : t("aw_datasource_mode_mirror");

    return (
        <ListRow
            last={last}
            title={name}
            description={sub}
            leading={<DataSourceIcon source="ente" markSrc={markSrc} />}
            end={
                <Chip
                    tone={chipTone(summary.state)}
                    dot
                    pulse={summary.state == "syncing"}
                    label={syncChipLabel(summary)}
                />
            }
            actions={
                <>
                    <AppButton
                        label={t("aw_vault_sync_now")}
                        size="row"
                        startIcon={Refresh01Icon}
                        busy={busy}
                        onClick={() => void syncNow()}
                    />
                    <ChoiceMenu
                        label={modeLabel(mode)}
                        disabled={busy}
                        items={[
                            {
                                label: modeLabel("display"),
                                description: t("aw_datasource_mode_display_body"),
                                selected: mode == "display",
                                onSelect: () => void changeMode("display"),
                            },
                            {
                                label: modeLabel("mirror"),
                                description: t("aw_datasource_mode_mirror_body"),
                                selected: mode == "mirror",
                                onSelect: () => void changeMode("mirror"),
                            },
                        ]}
                    >
                        {({ open }) => (
                            <Box
                                component="button"
                                type="button"
                                disabled={busy}
                                onClick={(e) => open(e.currentTarget)}
                                aria-haspopup="menu"
                                aria-label={t("aw_datasource_mode_label", {
                                    mode: modeLabel(mode),
                                })}
                                sx={[buttonSx("secondary", "row"), { gap: 0.5 }]}
                            >
                                <Box component="span">{modeLabel(mode)}</Box>
                                <DownChevron />
                            </Box>
                        )}
                    </ChoiceMenu>
                    <AppButton
                        label={t("aw_datasource_edit_title")}
                        size="row"
                        startIcon={PencilEdit02Icon}
                        onClick={() => setEditing((open) => !open)}
                    />
                    <AppButton
                        label={t("aw_vault_unbind")}
                        size="row"
                        tone="danger"
                        busy={busy}
                        onClick={() => void unbind()}
                    />
                </>
            }
        >
            {editing && (
                <Stack sx={{ pb: 1.5, gap: 1.25 }}>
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
                </Stack>
            )}
        </ListRow>
    );
};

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
