import { requestEnteBinding } from "@/services/auth-workers/vault/bind-account";
import {
    getEntries,
    getProviders,
    getVaultStatus,
    isUnlocked,
    mirrorSourceIntoVault,
    setProviderMode,
} from "@/services/auth-workers/vault/ui-session";
import { sourceModeOf, type SourceMode } from "@/services/auth-workers/vault/types";
import type { VaultStatus } from "@/services/auth-workers/vault/types";
import { Refresh03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useState } from "react";
import { DataSourceEdit, DataSourceEditButton } from "./DataSourceEdit";
import { DataSourceIcon } from "./DataSourceIdentity";
import { backTargetFor } from "./navigation";
import { AuthWorkersCard, InfoHint } from "./primitives";
import { useAdminSession } from "./session";
import { SettingsShell } from "./SettingsShell";
import { SourceModeSelect } from "./SourceModeSelect";

/**
 * The data source list.
 *
 * Every row is the same component with the same box: mark, name and status on
 * one line, the mode control and the row's actions on the right. Roye's
 * complaint was that the vault row and the Ente rows were drawn by different
 * code and came out at different sizes, so there is exactly one row here now,
 * and opening the editor does not change a row's height — the edit area swaps
 * in where the status line sits rather than adding a card underneath.
 */
const DataSourcesPage: React.FC = () => {
    const { state } = useAdminSession();
    const router = useRouter();
    const [revision, setRevision] = useState(0);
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
    const enteProviders = unlocked
        ? getProviders().filter((provider) => provider.type === "ente")
        : [];

    return (
        <SettingsShell
            title={t("aw_datasource_title")}
            subtitle={t("aw_datasource_subtitle")}
            backTo={backTargetFor("/data-sources")}
        >
            <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
                <DataSourceRow
                    source="kv"
                    name={status?.displayName || t("aw_datasource_kv_name")}
                    status={
                        status === undefined
                            ? t("aw_datasource_kv_unreachable")
                            : !status.initialized
                              ? t("aw_source_kv_uncreated")
                              : unlocked
                                ? t("aw_datasource_kv_entries", {
                                      count: getEntries("kv").length,
                                  })
                                : t("aw_datasource_kv_locked")
                    }
                    trailing={
                        <Typography sx={trailingNoteSx}>
                            {t("aw_datasource_mode_vault_note")}
                        </Typography>
                    }
                />
                {enteProviders.map((provider) => (
                    <EnteRow
                        key={provider.id}
                        id={provider.id}
                        name={provider.displayName || t("aw_source_ente")}
                        note={provider.note}
                        mode={sourceModeOf(provider)}
                        onChange={refresh}
                        onNotice={setNotice}
                    />
                ))}
                {unlocked && !enteProviders.length && (
                    <Stack sx={{ px: 2, py: 1.5 }}>
                        <Typography sx={rowNoteSx}>
                            {t("aw_datasource_empty")}
                        </Typography>
                    </Stack>
                )}
            </AuthWorkersCard>

            {unlocked ? (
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
            ) : (
                <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                    <FocusVisibleButton
                        color="primary"
                        onClick={() => void router.push("/vault")}
                        sx={primaryButtonSx}
                    >
                        {t("aw_vault_unlock_submit")}
                    </FocusVisibleButton>
                    <Typography sx={rowNoteSx}>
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
    name: string;
    status: string;
    note?: string;
    /** Right-hand control slot; identical width policy for every row. */
    trailing?: React.ReactNode;
    /** Shown in place of the status line while the row is being edited. */
    editor?: React.ReactNode;
    onEdit?: () => void;
}

/** The one row shape the list uses, for this deployment's vault and for Ente. */
const DataSourceRow: React.FC<DataSourceRowProps> = ({
    source,
    name,
    status,
    note,
    trailing,
    editor,
    onEdit,
}) => (
    <Stack
        data-testid="source-row"
        sx={(theme) => ({
            px: 2,
            minHeight: 64,
            justifyContent: "center",
            borderBottom: "1px solid",
            borderColor: "stroke.faint",
            "&:last-of-type": { borderBottom: "none" },
            ...theme.applyStyles("dark", { borderColor: "#2b2b2b" }),
        })}
    >
        <Stack
            direction="row"
            sx={{ gap: 1.5, alignItems: "center", minWidth: 0, py: 1.25 }}
        >
            <DataSourceIcon source={source} />
            <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 700 }}>
                        {name}
                    </Typography>
                    {note && <InfoHint text={note} />}
                </Stack>
                <Typography noWrap sx={rowNoteSx}>
                    {status}
                </Typography>
            </Stack>
            {trailing}
            {onEdit && <DataSourceEditButton onClick={onEdit} />}
        </Stack>
        {editor}
    </Stack>
);

/** One bound Ente source: same row, plus its mode control and mirror action. */
const EnteRow: React.FC<{
    id: string;
    name: string;
    note?: string;
    mode: SourceMode;
    onChange: () => void;
    onNotice: (notice: { tone: "ok" | "error"; text: string }) => void;
}> = ({ id, name, note, mode, onChange, onNotice }) => {
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState(() =>
        mode === "display"
            ? t("aw_datasource_mode_display_status")
            : t("aw_datasource_mode_mirror_status"),
    );

    const changeMode = async (next: SourceMode) => {
        setBusy(true);
        try {
            await setProviderMode(id, next);
            // Turning mirroring on copies the source's codes in immediately;
            // the mode is the instruction, so a user should not have to press a
            // second button to see it happen.
            setStatus(
                next === "display"
                    ? t("aw_datasource_mode_display_status")
                    : await mirrorAndDescribe(id),
            );
            onNotice({ tone: "ok", text: t("aw_datasource_mode_saved") });
            onChange();
        } catch (e) {
            log.error("Failed to change source mode", e);
            onNotice({ tone: "error", text: t("aw_datasource_mode_failed") });
        } finally {
            setBusy(false);
        }
    };

    const mirrorNow = async () => {
        setBusy(true);
        try {
            setStatus(await mirrorAndDescribe(id));
            onNotice({ tone: "ok", text: t("aw_datasource_mirror_saved") });
            onChange();
        } catch (e) {
            log.error("Failed to mirror source", e);
            onNotice({ tone: "error", text: t("aw_datasource_mode_failed") });
        } finally {
            setBusy(false);
        }
    };

    return (
        <DataSourceRow
            source="ente"
            name={name}
            note={note}
            status={status}
            onEdit={() => setEditing((open) => !open)}
            trailing={
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    {mode === "mirror" && (
                        <FocusVisibleButton
                            color="secondary"
                            disabled={busy}
                            onClick={() => void mirrorNow()}
                            aria-label={t("aw_datasource_mirror_now")}
                            title={t("aw_datasource_mirror_now")}
                            sx={iconButtonSx}
                        >
                            <HugeiconsIcon
                                icon={Refresh03Icon}
                                size={15}
                                strokeWidth={1.9}
                            />
                        </FocusVisibleButton>
                    )}
                    <SourceModeSelect
                        value={mode}
                        disabled={busy}
                        onChange={(next) => void changeMode(next)}
                    />
                </Stack>
            }
            editor={
                editing && (
                    <Box sx={{ pb: 1.25 }}>
                        <DataSourceEdit
                            source="ente"
                            name={name}
                            note={note}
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

const mirrorAndDescribe = async (id: string) => {
    const counts = await mirrorSourceIntoVault(id);
    return t("aw_datasource_mirror_done", counts);
};

const rowNoteSx = {
    fontSize: 11.5,
    fontWeight: 500,
    color: "text.muted",
};

const trailingNoteSx = {
    ...rowNoteSx,
    color: "text.faint",
    whiteSpace: "nowrap",
    display: { xs: "none", sm: "block" },
};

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
