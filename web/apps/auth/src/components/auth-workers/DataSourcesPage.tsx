import { requestEnteBinding } from "@/services/auth-workers/vault/bind-account";
import type { VaultStatus } from "@/services/auth-workers/vault/types";
import { vaultApi } from "@/services/auth-workers/vault/vault-api";
import {
    getEntries,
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
import { backTargetFor } from "./navigation";
import { AuthWorkersCard } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";
import { VaultSyncControls } from "./VaultSyncControls";

const DataSourcesPage: React.FC = () => {
    const { state } = useAdminSession();
    const router = useRouter();
    const [, refresh] = useState(0);
    if (state.status !== "signed-in") return null;
    return (
        <SettingsShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo={backTargetFor("/data-sources")}
        >
            <VaultSourceCard />
            {isUnlocked() ? (
                <>
                    <VaultSyncControls
                        onChange={() => refresh((value) => value + 1)}
                    />
                    <Button
                        onClick={() => {
                            requestEnteBinding();
                            void router.push("/login-ente");
                        }}
                    >
                        {t("aw_datasource_add_title")}
                    </Button>
                </>
            ) : (
                <Button onClick={() => void router.push("/vault")}>
                    {t("aw_vault_unlock_submit")}
                </Button>
            )}
        </SettingsShell>
    );
};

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
