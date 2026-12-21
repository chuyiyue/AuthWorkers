import { requestEnteBinding } from "@/services/auth-workers/vault/bind-account";
import type {
    EnteSourceMode,
    VaultStatus,
} from "@/services/auth-workers/vault/types";
import { vaultApi } from "@/services/auth-workers/vault/vault-api";
import {
    getEntries,
    getProviders,
    isUnlocked,
} from "@/services/auth-workers/vault/vault-session";
import { Button, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useEffect, useState } from "react";
import {
    DataSourceEdit,
    DataSourceEditButton,
    DataSourceHeader,
} from "./DataSourceEdit";
import { AuthWorkersCard } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";
import { ModeButton } from "./SourceModeControl";
import { VaultSyncControls } from "./VaultSyncControls";

const DataSourcesPage: React.FC = () => {
    const { state } = useAdminSession();
    const router = useRouter();
    const [, refresh] = useState(0);
    const [mode, setMode] = useState<EnteSourceMode>("display");
    if (state.status !== "signed-in") return null;
    return (
        <SettingsShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo="/vault"
        >
            <VaultSourceCard />
            {isUnlocked() ? (
                <>
                    <VaultSyncControls
                        onChange={() => refresh((value) => value + 1)}
                    />
                    <BindSource
                        mode={mode}
                        onModeChange={setMode}
                        onBind={() => {
                            // The mode travels with the request so the account
                            // is linked with the choice the user just made,
                            // instead of asking again after sign-in.
                            requestEnteBinding(mode);
                            void router.push("/login-ente");
                        }}
                    />
                </>
            ) : (
                <Button onClick={() => void router.push("/vault")}>
                    {t("aw_vault_unlock_submit")}
                </Button>
            )}
        </SettingsShell>
    );
};

/**
 * Adding a data source: pick what happens to its codes first, then sign in.
 *
 * The choice is the same control used to change an existing source, so the two
 * never describe the modes differently.
 */
const BindSource: React.FC<{
    mode: EnteSourceMode;
    onModeChange: (mode: EnteSourceMode) => void;
    onBind: () => void;
}> = ({ mode, onModeChange, onBind }) => (
    <Stack sx={{ gap: 1 }}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>
            {t("aw_datasource_add_title")}
        </Typography>
        <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
            <ModeButton
                label={t("aw_source_mode_display")}
                description={t("aw_source_mode_display_hint")}
                selected={mode === "display"}
                onClick={() => onModeChange("display")}
            />
            <ModeButton
                label={t("aw_source_mode_backup")}
                description={t("aw_source_mode_backup_hint")}
                selected={mode === "backup"}
                onClick={() => onModeChange("backup")}
            />
        </Stack>
        <Button onClick={onBind} sx={{ alignSelf: "flex-start" }}>
            {t("aw_datasource_add_title")}
        </Button>
    </Stack>
);

const VaultSourceCard: React.FC = () => {
    const [status, setStatus] = useState<VaultStatus>();
    const [failed, setFailed] = useState(false);
    const [editing, setEditing] = useState(false);
    useEffect(() => {
        void vaultApi
            .status()
            .then(setStatus)
            .catch(() => setFailed(true));
    }, []);
    const name = status?.displayName || t("aw_datasource_kv_name");
    const kind = !status?.initialized
        ? t("aw_source_kv_uncreated")
        : isUnlocked()
          ? t("aw_datasource_kv_entries", { count: getEntries("kv").length })
          : t("aw_datasource_kv_locked");
    const enteSources = isUnlocked()
        ? getProviders().filter(({ type }) => type === "ente")
        : [];
    return (
        <AuthWorkersCard>
            <Stack sx={{ gap: 1.5 }}>
                <DataSourceHeader
                    source="kv"
                    name={name}
                    kind={kind}
                    end={
                        status?.initialized && (
                            <DataSourceEditButton
                                onClick={() => setEditing(!editing)}
                            />
                        )
                    }
                />
                {failed && (
                    <Typography role="alert">
                        {t("aw_vault_load_error")}
                    </Typography>
                )}
                {enteSources.length > 0 && (
                    <Typography
                        sx={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            color: "text.muted",
                        }}
                    >
                        {t("aw_datasource_bound_count", {
                            count: enteSources.length,
                        })}
                    </Typography>
                )}
                {editing && (
                    <DataSourceEdit
                        source="kv"
                        name={name}
                        note={status?.note}
                        onDone={() => setEditing(false)}
                        onSaved={(meta) =>
                            setStatus(
                                (previous) =>
                                    previous && {
                                        ...previous,
                                        displayName: meta.name,
                                        note: meta.note,
                                    },
                            )
                        }
                    />
                )}
            </Stack>
        </AuthWorkersCard>
    );
};

export default DataSourcesPage;
