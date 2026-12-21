import type { SyncResult } from "@/services/auth-workers/sync/engine";
import type { EnteRestoration } from "@/services/auth-workers/vault/ente-sessions";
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
            setFailed(true);
        } finally {
            setBusy(false);
        }
    };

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
                <Typography>{`${name} · ${t("aw_source_ente")}`}</Typography>
            </Stack>
            {note && <Typography>{note}</Typography>}
            <Typography role="status">
                {failed || result?.state === "error"
                    ? t("aw_vault_error_network")
                    : busy
                      ? t("aw_vault_sync_running")
                      : state?.status === "expired" ||
                          state?.status === "revoked"
                        ? t("aw_vault_rebind")
                        : state?.status === "restored"
                          ? t("aw_vault_session_restored")
                          : t("aw_vault_rebind")}
                {result?.lastSyncAt &&
                    ` · ${new Date(result.lastSyncAt).toLocaleString()}`}
            </Typography>
            <FormControlLabel
                label={t("aw_vault_session_sync")}
                control={
                    <Checkbox
                        checked={state?.syncEnabled ?? true}
                        disabled={busy || !state}
                        onChange={(_, enabled) =>
                            void run(async () => {
                                await setEnteSessionSyncEnabled(id, enabled);
                                await restoreEnteSession(id);
                            })
                        }
                    />
                }
            />
            <Stack direction="row" sx={{ flexWrap: "wrap" }}>
                <Button
                    disabled={busy}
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
                    {t("aw_vault_sync_now")}
                </Button>
                <Button disabled={busy} onClick={() => setEditing(!editing)}>
                    {t("aw_datasource_edit_title")}
                </Button>
                <Button
                    disabled={busy || state?.status !== "restored"}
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
                        disabled={busy || !draftName.trim()}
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
                            disabled={busy}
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
