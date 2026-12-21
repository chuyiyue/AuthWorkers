import {
    getVaultMeta,
    isVaultConflictError,
    updateVaultMeta,
} from "@/services/auth-workers/vault/api";
import type { VaultMeta } from "@/services/auth-workers/vault/types";
import {
    prepareVault,
    vaultPasswordForRequest,
} from "@/services/auth-workers/vault/vault-session";
import { PencilEdit02Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, TextField, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import { DataSourceIcon } from "./DataSourceIdentity";
import { writeEnteLabel } from "./ente-label";

/**
 * Name and note for a data source.
 *
 * Two storage rules, because the two sources are not the same thing:
 *
 * - The KV vault is this deployment's own store, so its metadata is written
 *   through `PATCH /api/v1/vault/meta` and read back from the Worker. The screen
 *   renders what the Worker returned, never what was typed.
 * - Ente Cloud is somebody else's account. Only the label this app shows for it
 *   is ours to keep, so it is stored in this browser and the screen says so.
 *   Nothing is sent to Ente, and nothing there changes.
 */

type SaveState =
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved" }
    | { status: "failed"; message: string };

interface DataSourceEditProps {
    source: "kv" | "ente";
    /** Name currently displayed, used to seed the fields. */
    name: string;
    note?: string;
    onDone: () => void;
    onSaved?: (meta: { name: string; note: string }) => void;
}

export const DataSourceEdit: React.FC<DataSourceEditProps> = ({
    source,
    name,
    note,
    onDone,
    onSaved,
}) => {
    const [draftName, setDraftName] = useState(name);
    const [draftNote, setDraftNote] = useState(note ?? "");
    const [state, setState] = useState<SaveState>({ status: "idle" });
    const [locked, setLocked] = useState(false);

    useEffect(() => {
        if (source != "kv") return;
        // The vault metadata is encrypted, so it can only be read with the
        // password. When this tab has none, the edit is refused with a reason
        // instead of pretending the save worked.
        const load = async () => {
            try {
                const prepared = await prepareVault();
                if (
                    !prepared.status?.initialized ||
                    !prepared.alreadyUnlocked
                ) {
                    setLocked(true);
                    return;
                }
                const meta = await getVaultMeta();
                if (!meta) return;
                setDraftName((current) => current || meta.name);
                setDraftNote((current) => current || meta.note);
            } catch {
                setLocked(!vaultPasswordForRequest());
            }
        };
        void load();
    }, [source]);

    const save = useCallback(async () => {
        const next = { name: draftName.trim(), note: draftNote.trim() };
        setState({ status: "saving" });
        try {
            if (source == "kv") {
                const password = vaultPasswordForRequest();
                if (!password) {
                    setLocked(true);
                    setState({
                        status: "failed",
                        message: t("aw_datasource_edit_locked"),
                    });
                    return;
                }
                const saved: VaultMeta = await updateVaultMeta(next, password);
                onSaved?.(saved);
            } else {
                // Ente's display name is a local label; there is no field for it
                // on the account and this app does not write to Ente.
                writeEnteLabel(next);
                onSaved?.(next);
            }
            setState({ status: "saved" });
            onDone();
        } catch (e) {
            log.error("Failed to save data source metadata", e);
            setState({
                status: "failed",
                message: isVaultConflictError(e)
                    ? t("aw_vault_error_conflict")
                    : t("aw_datasource_edit_failed"),
            });
        }
    }, [draftName, draftNote, onDone, onSaved, source]);

    return (
        <Stack
            component="form"
            onSubmit={(e) => {
                e.preventDefault();
                void save();
            }}
            sx={{ gap: 1.25, mt: 1.5, pl: { xs: 0, sm: 6 } }}
        >
            <Stack direction={{ xs: "column", sm: "row" }} sx={{ gap: 1.25 }}>
                <TextField
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    label={t("aw_datasource_edit_name")}
                    size="small"
                    fullWidth
                    id={`datasource-name-${source}`}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={fieldSx}
                />
                <TextField
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    label={t("aw_datasource_edit_note")}
                    size="small"
                    fullWidth
                    id={`datasource-note-${source}`}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={fieldSx}
                />
            </Stack>
            {source == "ente" && (
                <Typography
                    sx={{
                        fontSize: 11.5,
                        fontWeight: 500,
                        lineHeight: "17px",
                        color: "text.faint",
                        textWrap: "pretty",
                    }}
                >
                    {t("aw_datasource_edit_local_only")}
                </Typography>
            )}
            {locked && (
                <Typography
                    role="alert"
                    sx={{ fontSize: 11.5, fontWeight: 600, color: "#b54708" }}
                >
                    {t("aw_datasource_edit_locked")}
                </Typography>
            )}
            {state.status == "failed" && (
                <Typography
                    role="alert"
                    sx={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: "critical.main",
                    }}
                >
                    {state.message}
                </Typography>
            )}
            {state.status == "saved" && (
                <Stack
                    role="status"
                    direction="row"
                    sx={{ gap: 0.5, alignItems: "center", color: "#12b76a" }}
                >
                    <HugeiconsIcon
                        icon={Tick02Icon}
                        size={14}
                        strokeWidth={2.4}
                    />
                    <Typography sx={{ fontSize: 11.5, fontWeight: 600 }}>
                        {t("aw_datasource_edit_saved")}
                    </Typography>
                </Stack>
            )}
            <Stack direction="row" sx={{ gap: 1 }}>
                <FocusVisibleButton
                    color="secondary"
                    onClick={onDone}
                    sx={secondaryButtonSx}
                >
                    {t("cancel")}
                </FocusVisibleButton>
                <FocusVisibleButton
                    color="secondary"
                    type="submit"
                    disabled={state.status == "saving" || !draftName.trim()}
                    sx={primaryButtonSx}
                >
                    {state.status == "saving"
                        ? t("aw_datasource_edit_saving")
                        : t("aw_datasource_edit_save")}
                </FocusVisibleButton>
            </Stack>
        </Stack>
    );
};

/** Name plus the pen that opens `DataSourceEdit` for it. */
export const DataSourceEditButton: React.FC<{ onClick: () => void }> = ({
    onClick,
}) => (
    <FocusVisibleButton
        color="secondary"
        onClick={onClick}
        aria-label={t("aw_datasource_edit_title")}
        title={t("aw_datasource_edit_title")}
        sx={(theme) => ({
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
        })}
    >
        <HugeiconsIcon icon={PencilEdit02Icon} size={15} strokeWidth={1.9} />
    </FocusVisibleButton>
);

/** Mark, name and kind, the way both the list and the filter draw a source. */
export const DataSourceHeader: React.FC<{
    source: "kv" | "ente";
    name: string;
    kind: string;
    active?: boolean;
    end?: React.ReactNode;
}> = ({ source, name, kind, active = true, end }) => (
    <Stack direction="row" sx={{ gap: 1.5, alignItems: "center", minWidth: 0 }}>
        <DataSourceIcon {...{ source, active }} />
        <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
            <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 700 }}>
                {name}
            </Typography>
            <Typography
                sx={{ fontSize: 11.5, fontWeight: 500, color: "text.muted" }}
            >
                {kind}
            </Typography>
        </Stack>
        {end}
        <Box sx={{ display: "flex" }} />
    </Stack>
);

const fieldSx = {
    "& .MuiFormHelperText-root": {
        mx: 0,
        mt: 0.5,
        fontSize: 11.5,
        fontWeight: 500,
    },
};

const secondaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 32,
    px: 1.5,
    borderRadius: "8px",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "#f4f4f4",
    "&:hover": { backgroundColor: "#ececec" },
    ...theme.applyStyles("dark", {
        backgroundColor: "#2b2b2b",
        "&:hover": { backgroundColor: "#333" },
    }),
});

const primaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 32,
    px: 1.5,
    borderRadius: "8px",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "none",
    color: "#fff",
    backgroundColor: theme.vars.palette.accent.main,
    "&:hover": { filter: "brightness(1.08)" },
    "&.Mui-disabled": { color: "text.faint", backgroundColor: "fill.faint" },
});
