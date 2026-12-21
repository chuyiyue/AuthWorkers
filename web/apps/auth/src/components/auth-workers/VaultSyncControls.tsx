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
import type { EnteRestoration } from "@/services/auth-workers/vault/ente-sessions";
import type { SyncResult } from "@/services/auth-workers/sync/engine";
import {
    Button,
    Checkbox,
    FormControlLabel,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { DataSourceIcon } from "./DataSourceIdentity";
import { t } from "i18next";
import React, { useEffect, useState } from "react";

export const VaultSyncControls: React.FC<{ onChange: () => void }> = ({
    onChange,
}) => (
    <Stack sx={{ gap: 1 }}>
        {getProviders()
            .filter((provider) => provider.type === "ente")
            .map((provider) => (
                <EnteSource
                    key={provider.id}
                    id={provider.id}
                    name={provider.displayName}
                    note={provider.note ?? ""}
                    onChange={onChange}
                />
            ))}
    </Stack>
);

const EnteSource: React.FC<{
    id: string;
    name: string;
    note: string;
    onChange: () => void;
}> = ({ id, name, note, onChange }) => {
    const [state, setState] = useState<EnteRestoration>();
    const [result, setResult] = useState<SyncResult>();
    const [restoring, setRestoring] = useState(true);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [editing, setEditing] = useState(false);
    const [draftName, setName] = useState(name);
    const [draftNote, setNote] = useState(note);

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
                <DataSourceIcon source="ente" size="inline" />
                <Typography sx={{ overflowWrap: "anywhere" }}>{name} · Ente Auth</Typography>
            </Stack>
            {note && <Typography>{note}</Typography>}
            <Typography role="status">
                {status}
                {!working && result?.lastSyncAt &&
                    ` · ${new Date(result.lastSyncAt).toLocaleString()}`}
            </Typography>
            <FormControlLabel
                label={t("aw_vault_session_sync")}
                control={
                    <Checkbox
                        checked={state?.syncEnabled ?? true}
                        disabled={working || !state}
                        onChange={(_, enabled) =>
                            void run(async () => {
                                await setEnteSessionSyncEnabled(id, enabled);
                                setResult((await restoreEnteSession(id)).syncResult);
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
                                    ? await engine.syncNow()
                                    : (await restoreEnteSession(id)).syncResult,
                            );
                        })
                    }
                >
                    {working ? t("aw_vault_sync_running") : t("aw_vault_sync_now")}
                </Button>
                <Button disabled={working} onClick={() => setEditing(!editing)}>
                    {t("aw_datasource_edit_title")}
                </Button>
                <Button
                    disabled={working || state?.status !== "restored"}
                    onClick={() => {
                        if (window.confirm(t("aw_vault_unbind")))
                            void run(async () => {
                                await removeEnteSession(id);
                                setResult(undefined);
                            });
                    }}
                >
                    {t("aw_vault_unbind")}
                </Button>
            </Stack>
            {editing && (
                <>
                    <TextField
                        label={t("aw_datasource_edit_name")}
                        value={draftName}
                        onChange={(event) => setName(event.target.value)}
                    />
                    <TextField
                        label={t("aw_datasource_edit_note")}
                        value={draftNote}
                        onChange={(event) => setNote(event.target.value)}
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
                                    note: draftNote.trim(),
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
