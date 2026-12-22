import type { EnteRestoration } from "@/services/auth-workers/vault/ente-sessions";
import {
    getEnteRestoration,
    setEnteSessionSyncEnabled,
    waitForEnteRestoration,
} from "@/services/auth-workers/vault/vault-session";
import { Checkbox, FormControlLabel, Stack, Typography } from "@mui/material";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useEffect, useState } from "react";
import { fontSize } from "./design";
import { InfoHint } from "./ui";

/**
 * The Ente session's own sync switch, inside the source's card.
 *
 * It used to live on a second card under the account's summary card, which is
 * exactly the "two big cards for one account" Roye flagged. The switch now
 * opens with the row's editor, in the same card as the account it belongs to.
 */
export const SourceSessionToggle: React.FC<{
    id: string;
    onChange: () => void;
}> = ({ id, onChange }) => {
    const [state, setState] = useState<EnteRestoration>();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let alive = true;
        void waitForEnteRestoration()
            .then(() => getEnteRestoration(id))
            .then((next) => {
                if (alive) setState(next);
            })
            .catch(() => {
                if (alive) setFailed(true);
            });
        return () => {
            alive = false;
        };
    }, [id]);

    const toggle = async (enabled: boolean) => {
        setBusy(true);
        setFailed(false);
        try {
            await setEnteSessionSyncEnabled(id, enabled);
            setState(await getEnteRestoration(id));
            onChange();
        } catch (e) {
            log.error("Failed to change Ente session sync", e);
            setFailed(true);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack
            direction="row"
            sx={{ alignItems: "center", gap: 0.5, flexWrap: "wrap" }}
        >
            <FormControlLabel
                label={t("aw_vault_session_sync")}
                control={
                    <Checkbox
                        size="small"
                        checked={state?.syncEnabled ?? true}
                        disabled={busy || !state}
                        onChange={(_, enabled) => void toggle(enabled)}
                        sx={{ p: 0.5, mr: 0.5 }}
                    />
                }
                sx={{
                    mr: 0,
                    gap: 0.25,
                    "& .MuiFormControlLabel-label": {
                        fontSize: fontSize.caption,
                        fontWeight: 600,
                    },
                }}
            />
            <InfoHint text={t("aw_datasource_session_sync_hint")} />
            {failed && (
                <Typography
                    role="alert"
                    sx={{
                        fontSize: fontSize.micro,
                        fontWeight: 600,
                        color: "critical.main",
                    }}
                >
                    {t("aw_vault_sync_vault_error")}
                </Typography>
            )}
        </Stack>
    );
};
