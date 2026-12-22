import type { SyncResult } from "@/services/auth-workers/sync/engine";
import type { EnteRestoration } from "@/services/auth-workers/vault/ente-sessions";
import type { SourceMode } from "@/services/auth-workers/vault/types";
import { getUiSettings } from "@/services/auth-workers/vault/ui-session";
import {
    getEnteRestoration,
    getProviders,
    getRestoredEnteSync,
    removeEnteSession,
    restoreEnteSession,
    saveEnteProvider,
    setEnteSessionSyncEnabled,
    waitForEnteRestoration,
} from "@/services/auth-workers/vault/vault-session";
import {
    Button,
    Checkbox,
    FormControlLabel,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { t } from "i18next";
import React, { useEffect, useState } from "react";
import { DataSourceIcon } from "./DataSourceIdentity";
import { SourceModeControl } from "./SourceModeControl";
import { sourceIconSrc } from "./source-icons";

export const VaultSyncControls: React.FC<{
    onChange: () => void;
    onModeChange?: (sourceId: string, mode: SourceMode) => void;
    modes?: Record<string, SourceMode | undefined>;
}> = ({ onChange, onModeChange, modes }) => (
    <Stack sx={{ gap: 1 }}>
        {getProviders()
            .filter((provider) => provider.type === "ente")
            .map((provider) => (
                <EnteSource
                    key={provider.id}
                    id={provider.id}
                    name={provider.displayName}
                    mode={modes?.[provider.id] ?? provider.mode ?? "display"}
                    {...(onModeChange && {
                        onMode: (next: SourceMode) =>
                            onModeChange(provider.id, next),
                    })}
                    markSrc={sourceIconSrc(
                        getUiSettings().sourceIcons?.[provider.id],
                    )}
                    onChange={onChange}
                />
            ))}
    </Stack>
);

const EnteSource: React.FC<{
    id: string;
    name: string;
    mode: SourceMode;
    onMode?: (mode: SourceMode) => void;
    markSrc?: string;
    onChange: () => void;
}> = ({ id, name, mode, onMode, markSrc, onChange }) => {
    const [state, setState] = useState<EnteRestoration>();
    const [result, setResult] = useState<SyncResult>();
    const [restoring, setRestoring] = useState(true);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [editing, setEditing] = useState(false);
    const [draftName, setName] = useState(name);
    const [modeError, setModeError] = useState<string>();
    const [unbound, setUnbound] = useState(false);

    useEffect(() => {
        let alive = true;
        void waitForEnteRestoration()
            .then(() => getEnteRestoration(id))
            .then((next) => {
                if (alive) {
                    setState(next);
                    setResult(next?.syncResult);
                }
            })
            .catch(() => {
                if (alive) setFailed(true);
            })
            .finally(() => {
                if (alive) setRestoring(false);
            });
        return () => {
            alive = false;
        };
    }, [id]);

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        setFailed(false);
        try {
            await action();
            setState(await getEnteRestoration(id));
            onChange();
        } catch {
            setState(await getEnteRestoration(id).catch(() => undefined));
            setFailed(true);
        } finally {
            setBusy(false);
        }
    };

    const working = busy || restoring;
    const failure = result?.failure;
    const status = working
        ? t("aw_vault_sync_running")
        : state?.status === "expired" || state?.status === "revoked"
          ? t("aw_vault_sync_expired")
          : failed
            ? t("aw_vault_sync_vault_error")
            : failure?.kind === "http"
              ? t("aw_vault_sync_http", { status: failure.status })
              : failure?.kind === "network"
                ? t("aw_vault_sync_network")
                : failure?.kind === "decrypt" || state?.failure === "decrypt"
                  ? t("aw_vault_sync_decrypt")
                  : failure?.kind === "response"
                    ? t("aw_vault_sync_response")
                    : failure?.kind === "vault" || state?.status === "error"
                      ? t("aw_vault_sync_vault_error")
                      : result?.state === "complete"
                        ? t("aw_vault_sync_complete", result.counts)
                        : state?.status === "restored"
                          ? t("aw_vault_session_restored")
                          : t("aw_vault_rebind");
    // The provider row can outlive a broken session (expired, revoked, never
    // restored). Unbinding must stay available in exactly that state, otherwise
    // the only way out is a working connection.

    return (
        <Stack
            sx={{
                gap: 1,
                p: 2,
                border: 1,
                borderColor: "divider",
                borderRadius: 2,
            }}
        >
            <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                <DataSourceIcon source="ente" size="inline" {...{ markSrc }} />
                <Typography sx={{ overflowWrap: "anywhere" }}>
                    {`${name} · ${t("aw_source_ente")}`}
                </Typography>
            </Stack>
            <Typography role="status">
                {status}
                {!working &&
                    result?.lastSyncAt &&
                    ` · ${new Date(result.lastSyncAt).toLocaleString()}`}
            </Typography>
            {result?.pullCounts && (
                <Typography
                    role="status"
                    sx={{
                        fontSize: 12.5,
                        fontWeight: 500,
                        color: "text.muted",
                        overflowWrap: "anywhere",
                    }}
                >
                    {t("aw_vault_pull_counts", { ...result.pullCounts })}
                </Typography>
            )}
            {onMode && (
                <SourceModeControl
                    sourceId={id}
                    mode={mode}
                    disabled={working}
                    onChanged={(next) => {
                        onMode(next);
                        onChange();
                    }}
                    onError={setModeError}
                />
            )}
            {modeError && (
                <Typography role="alert" sx={{ color: "critical.main" }}>
                    {modeError}
                </Typography>
            )}
            <FormControlLabel
                label={t("aw_vault_session_sync")}
                control={
                    <Checkbox
                        checked={state?.syncEnabled ?? true}
                        disabled={working || !state}
                        onChange={(_, enabled) =>
                            void run(async () => {
                                await setEnteSessionSyncEnabled(id, enabled);
                                setResult(
                                    (await restoreEnteSession(id, "manual"))
                                        .syncResult,
                                );
                            })
                        }
                    />
                }
            />
            <Stack
                direction="row"
                useFlexGap
                sx={{
                    gap: 1,
                    flexWrap: "wrap",
                    "& > button": { maxWidth: "100%", whiteSpace: "normal" },
                }}
            >
                <Button
                    disabled={working}
                    onClick={() =>
                        void run(async () => {
                            const engine = await getRestoredEnteSync(id);
                            setResult(
                                engine
                                    ? await engine.syncNow("manual")
                                    : (await restoreEnteSession(id, "manual"))
                                          .syncResult,
                            );
                        })
                    }
                >
                    {working
                        ? t("aw_vault_sync_running")
                        : t("aw_vault_sync_now")}
                </Button>
                <Button disabled={working} onClick={() => setEditing(!editing)}>
                    {t("aw_datasource_edit_title")}
                </Button>
                <Button
                    // Deliberately never disabled by connection state: unbinding
                    // is how a broken or expired source is removed. `critical`
                    // gives the contained button its own contrast text in both
                    // themes; overriding `color` with "inherit" is what made the
                    // label white on the white dark-mode fill.
                    color="critical"
                    disabled={busy}
                    onClick={() => {
                        if (window.confirm(t("aw_vault_unbind_confirm"))) {
                            void run(async () => {
                                await removeEnteSession(id);
                                setResult(undefined);
                                setUnbound(true);
                            });
                        }
                    }}
                >
                    {t("aw_vault_unbind")}
                </Button>
            </Stack>
            {unbound && (
                <Typography
                    role="status"
                    sx={{ fontSize: 12.5, fontWeight: 600, color: "#027a48" }}
                >
                    {t("aw_vault_unbind_done")}
                </Typography>
            )}
            {editing && (
                <>
                    <TextField
                        label={t("aw_datasource_edit_name")}
                        value={draftName}
                        onChange={(event) => setName(event.target.value)}
                    />
                    <Button
                        disabled={working || !draftName.trim()}
                        onClick={() =>
                            void run(async () => {
                                const original = getProviders().find(
                                    (provider) => provider.id === id,
                                );
                                await saveEnteProvider({
                                    id,
                                    displayName: draftName.trim(),
                                    icon: original?.icon,
                                });
                                setEditing(false);
                            })
                        }
                    >
                        {t("aw_datasource_edit_save")}
                    </Button>
                </>
            )}
            {result?.conflictItems.map((conflict, index) => (
                <Stack direction="row" key={index} sx={{ flexWrap: "wrap" }}>
                    {conflict.choices.map((choice) => (
                        <Button
                            key={choice}
                            disabled={working}
                            onClick={() =>
                                void run(async () => {
                                    const engine =
                                        await getRestoredEnteSync(id);
                                    if (engine)
                                        setResult(
                                            await engine.resolveConflict(
                                                conflict,
                                                choice,
                                            ),
                                        );
                                })
                            }
                        >
                            {t(
                                choice === "keep-kv"
                                    ? "aw_vault_keep_kv"
                                    : choice === "keep-ente"
                                      ? "aw_vault_keep_ente"
                                      : "aw_vault_keep_both",
                            )}
                        </Button>
                    ))}
                </Stack>
            ))}
        </Stack>
    );
};
