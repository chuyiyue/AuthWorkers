import {
    getVaultMeta,
    getVaultStatusIfAvailable,
    listVaultEntries,
} from "@/services/auth-workers/vault/api";
import type { VaultStatus } from "@/services/auth-workers/vault/types";
import {
    useVaultSession,
    vaultPasswordForRequest,
} from "@/services/auth-workers/vault/vault-session";
import { Link01Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import type { EnteReadonlyStatus, SyncStatusComponent } from "./contract";
import {
    DataSourceEdit,
    DataSourceEditButton,
    DataSourceHeader,
} from "./DataSourceEdit";
import { ReadonlyStatusChip } from "./DataSourcePieces";
import { demoReadonlyStatus } from "./demo";
import { readEnteLabel } from "./ente-label";
import {
    AuthWorkersCard,
    DisabledNote,
    InfoHint,
    SectionHeader,
    SettingsRow,
} from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";

/**
 * Placeholder for the sync status widget. The Ente read-only line provides the
 * real `SyncStatus`; this branch keeps the mount point and its props in place
 * so integration replaces one import. It shows only what the status carries,
 * never secrets.
 */
const PlaceholderSyncStatus: SyncStatusComponent = ({ status }) => (
    <AuthWorkersCard>
        <Stack sx={{ gap: 1.5 }}>
            <SectionHeader
                title={t("aw_datasource_sync_title")}
                hint={t("aw_datasource_sync_hint")}
            />
            <ReadonlyStatusChip state={status.state} />
            <Stack sx={{ gap: 0.5 }}>
                <MetricRow
                    label={t("aw_datasource_synced")}
                    value={String(status.syncedCount)}
                />
                <MetricRow
                    label={t("aw_datasource_failed")}
                    value={String(status.failedCount)}
                />
                <MetricRow
                    label={t("aw_datasource_deleted")}
                    value={String(status.deletedCount)}
                />
                <MetricRow
                    label={t("aw_datasource_last_sync")}
                    value={
                        status.lastSyncAt === null
                            ? t("aw_common_never")
                            : new Date(status.lastSyncAt).toLocaleString()
                    }
                />
            </Stack>
            {status.errorMessage && (
                <Typography
                    role="alert"
                    sx={{ fontSize: 12, color: "critical.main" }}
                >
                    {status.errorMessage}
                </Typography>
            )}
            <Typography
                component="p"
                sx={{ m: 0, fontSize: 12, color: "text.faint" }}
            >
                {t("aw_sample_data")}
            </Typography>
        </Stack>
    </AuthWorkersCard>
);

const MetricRow: React.FC<{ label: string; value: string }> = ({
    label,
    value,
}) => (
    <Stack direction="row" sx={{ justifyContent: "space-between", gap: 2 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 500, color: "text.muted" }}>
            {label}
        </Typography>
        <Typography
            sx={{
                fontSize: 12,
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
            }}
        >
            {value}
        </Typography>
    </Stack>
);

/**
 * Data sources.
 *
 * The KV vault comes first because it is where the codes live: it is this
 * deployment's own store, it is editable here, and it counts its entries. Ente
 * Cloud is an advanced, optional entry underneath it — read-only by
 * construction, since it is somebody else's account.
 *
 * Anything that does not work yet stays visible but disabled, with the reason
 * attached as a single visible note. Explanations that are not needed to use the
 * screen live in the ⓘ tooltip, never in both places.
 */
const DataSourcesPage: React.FC = () => {
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    const boundStatus: EnteReadonlyStatus = demoReadonlyStatus;
    const SyncStatus = PlaceholderSyncStatus;

    return (
        <SettingsShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo="/vault"
        >
            <VaultSourceCard />

            <EnteSourceCard />

            <AuthWorkersCard>
                <Stack sx={{ gap: 1.5 }}>
                    <SectionHeader
                        title={t("aw_datasource_actions_title")}
                        description={t("aw_datasource_actions_body")}
                    />
                    <DataSourceActionRow
                        icon={<HugeiconsIcon icon={Link01Icon} size={18} />}
                        title={t("aw_datasource_export_title")}
                        description={t("aw_datasource_export_body")}
                        reason={t("aw_disabled_phase_v02")}
                    />
                    <DataSourceActionRow
                        icon={
                            <HugeiconsIcon
                                icon={MoreHorizontalIcon}
                                size={18}
                            />
                        }
                        title={t("aw_datasource_unbind_title")}
                        description={t("aw_datasource_unbind_body")}
                        reason={t("aw_datasource_unbind_reason")}
                    />
                </Stack>
            </AuthWorkersCard>

            <AuthWorkersCard>
                <SettingsRow
                    title={t("aw_datasource_add_title")}
                    description={t("aw_datasource_add_body")}
                >
                    <DisabledNote reason={t("aw_datasource_add_reason")} />
                </SettingsRow>
            </AuthWorkersCard>

            <SyncStatus status={boundStatus} />

            <Typography
                component="p"
                sx={{ m: 0, fontSize: 12, color: "text.faint" }}
            >
                {t("aw_sample_data")}
            </Typography>
        </SettingsShell>
    );
};

export default DataSourcesPage;

/**
 * The vault row. It reports what the Worker actually holds - created or not,
 * unlocked in this tab or not, how many codes - instead of a static blurb, and
 * the name is edited in place.
 */
const VaultSourceCard: React.FC = () => {
    const unlockedAt = useVaultSession();
    const [status, setStatus] = useState<VaultStatus | undefined>();
    const [count, setCount] = useState<number | undefined>();
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState<string | undefined>();

    const readVault = useCallback(async () => {
        const next = await getVaultStatusIfAvailable();
        setStatus(next);
        if (!next?.initialized) {
            setCount(undefined);
            return;
        }
        try {
            const password = vaultPasswordForRequest();
            if (!password) return;
            const entries = await listVaultEntries(password);
            setCount(entries.length);
            const meta = await getVaultMeta();
            if (meta?.name) setName(meta.name);
        } catch {
            // Locked: the count and the name are encrypted, so the row shows
            // what it can and the lock state in the kind line. Not an error.
            setCount(undefined);
            setName(undefined);
        }
    }, []);

    useEffect(() => {
        void readVault();
    }, [readVault, unlockedAt]);

    // Only claim "unlocked" when the vault exists; an absent vault has no lock.
    const unlocked = !!status?.initialized && !!unlockedAt;
    const displayName = name || t("aw_datasource_kv_name");
    const kind = !status?.initialized
        ? t("aw_source_kv_uncreated")
        : !unlocked
          ? t("aw_datasource_kv_locked")
          : count === undefined
            ? t("aw_source_kv_kind")
            : `${t("aw_source_kv_kind")} · ${t("aw_datasource_kv_entries", { count })}`;

    return (
        <AuthWorkersCard>
            <Stack sx={{ gap: 1.5 }}>
                <DataSourceHeader
                    source="kv"
                    name={displayName}
                    kind={kind}
                    end={
                        <DataSourceEditButton
                            onClick={() => setEditing((v) => !v)}
                        />
                    }
                />
                {editing && (
                    <DataSourceEdit
                        source="kv"
                        name={displayName}
                        onDone={() => setEditing(false)}
                        onSaved={(meta) => setName(meta.name)}
                    />
                )}
                <Stack sx={{ gap: 0.5, pl: { xs: 0, sm: 6 } }}>
                    <Typography
                        sx={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            lineHeight: "18px",
                            color: "text.muted",
                            textWrap: "pretty",
                        }}
                    >
                        {t("aw_datasource_add_kv_body")}
                    </Typography>
                    {!status?.initialized && (
                        <DisabledNote
                            reason={t("aw_datasource_kv_not_created")}
                        />
                    )}
                </Stack>
            </Stack>
        </AuthWorkersCard>
    );
};

/** Ente Cloud: optional, read-only, and labelled as advanced. */
const EnteSourceCard: React.FC = () => {
    const [editing, setEditing] = useState(false);
    const [label, setLabel] = useState(() => readEnteLabel());

    const name = label?.name || t("aw_datasource_ente_name");

    return (
        <AuthWorkersCard>
            <Stack sx={{ gap: 1.5 }}>
                <DataSourceHeader
                    source="ente"
                    name={name}
                    kind={t("aw_datasource_ente_kind")}
                    end={
                        <Stack direction="row" sx={{ gap: 1 }}>
                            <AdvancedChip />
                            <DataSourceEditButton
                                onClick={() => setEditing((v) => !v)}
                            />
                        </Stack>
                    }
                />
                {editing && (
                    <DataSourceEdit
                        source="ente"
                        name={name}
                        note={label?.note}
                        onDone={() => setEditing(false)}
                        onSaved={(meta) => setLabel(meta)}
                    />
                )}
                <Stack sx={{ gap: 0.5, pl: { xs: 0, sm: 6 } }}>
                    <Stack
                        direction="row"
                        sx={{ gap: 0.25, alignItems: "center" }}
                    >
                        <Typography
                            sx={{
                                fontSize: 12.5,
                                fontWeight: 500,
                                lineHeight: "18px",
                                color: "text.muted",
                                textWrap: "pretty",
                            }}
                        >
                            {label?.note ||
                                t("aw_datasource_ente_advanced_body")}
                        </Typography>
                        <InfoHint text={t("aw_datasource_ente_hint")} />
                    </Stack>
                    <DisabledNote reason={t("aw_datasource_readonly_reason")} />
                </Stack>
            </Stack>
        </AuthWorkersCard>
    );
};

const AdvancedChip: React.FC = () => (
    <Box
        sx={{
            px: 0.75,
            height: 20,
            display: "flex",
            alignItems: "center",
            borderRadius: "6px",
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: "0.02em",
            textTransform: "uppercase",
            flexShrink: 0,
            color: "text.muted",
            backgroundColor: "fill.faint",
        }}
    >
        {t("aw_entry_ente_advanced")}
    </Box>
);

interface DataSourceActionRowProps {
    icon: React.ReactNode;
    title: string;
    description: string;
    reason: string;
}

const DataSourceActionRow: React.FC<DataSourceActionRowProps> = ({
    icon,
    title,
    description,
    reason,
}) => (
    <Stack sx={{ gap: 1 }}>
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
            <Box aria-hidden sx={{ display: "flex", color: "text.faint" }}>
                {icon}
            </Box>
            <Stack sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
                    {title}
                </Typography>
                <Typography
                    sx={{
                        fontSize: 12,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {description}
                </Typography>
            </Stack>
            <FocusVisibleButton
                color="secondary"
                disabled
                aria-disabled
                title={reason}
                sx={(theme) => ({
                    minWidth: 0,
                    height: 32,
                    px: 1.5,
                    borderRadius: "10px",
                    fontSize: 12,
                    fontWeight: 700,
                    color: "text.faint",
                    backgroundColor: "fill.faint",
                    "&.Mui-disabled": { color: "text.faint" },
                    ...theme.applyStyles("dark", {
                        backgroundColor: "#1b1b1b",
                    }),
                })}
            >
                {t("aw_common_coming_soon")}
            </FocusVisibleButton>
        </Stack>
        <Box sx={{ pl: 4 }}>
            <DisabledNote reason={reason} />
        </Box>
    </Stack>
);
