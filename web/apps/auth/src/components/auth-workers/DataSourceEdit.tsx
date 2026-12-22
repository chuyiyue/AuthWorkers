import {
    getUiSettings,
    isVaultConflictError,
    saveUiSettings,
    updateVaultMeta,
} from "@/services/auth-workers/vault/ui-session";
import {
    Delete02Icon,
    PencilEdit02Icon,
    Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Stack,
    TextField,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useState } from "react";
import { DataSourceIcon } from "./DataSourceIdentity";
import { SourceIconPicker } from "./SourceIconPicker";
import { InlineSpinner } from "./SyncStatusBubble";

/**
 * Name and logo for a data source.
 *
 * One storage rule for both sources: the shape is saved on the account, not in
 * this browser.
 *
 * - The KV vault is this deployment's own store, so its name is written through
 *   `PATCH /api/v1/vault/meta` and read back from the Worker. The screen renders
 *   what the Worker returned, never what was typed.
 * - Ente Auth is somebody else's account, so what gets saved is only what this
 *   app shows for it: the label and the logo, in the vault's settings record
 *   (`PUT /api/v1/vault/settings`), encrypted with the vault key, so they come
 *   back on the next device and nothing is written to Ente.
 *
 * The note field is gone. Every data source had exactly one line of identity —
 * whom it belongs to — and a second free-text box next to it only ever held a
 * duplicate of the name or was left empty. A stored note is not deleted from the
 * record (older builds still read it); it just is not shown or edited here.
 */

type SaveState =
    | { status: "idle" }
    | { status: "saving" }
    | { status: "saved" }
    | { status: "failed"; message: string };

interface DataSourceEditProps {
    source: "kv" | "ente";
    /**
     * The bound account's id. Each Ente account keeps its own label, so renaming
     * one does not rename every other account of the same type.
     */
    sourceId?: string;
    /** Name currently displayed, used to seed the field. */
    name: string;
    /** Chosen logo id for this source, if any. */
    iconId?: string;
    onDone: () => void;
    onSaved?: (saved: { name: string; iconId?: string }) => void;
}

export const DataSourceEdit: React.FC<DataSourceEditProps> = ({
    source,
    sourceId,
    name,
    iconId,
    onDone,
    onSaved,
}) => {
    const [draftName, setDraftName] = useState(name);
    const [draftIcon, setDraftIcon] = useState(iconId);
    const [state, setState] = useState<SaveState>({ status: "idle" });
    const saving = state.status == "saving";

    const save = useCallback(async () => {
        const nextName = draftName.trim();
        setState({ status: "saving" });
        try {
            if (source == "kv") {
                const saved = await updateVaultMeta({ name: nextName });
                // The logo is a preference, so it lives with the preferences
                // even when the source is this deployment's own vault.
                await writeSourceIcon(source, draftIcon);
                onSaved?.({ name: saved.name, iconId: draftIcon });
            } else {
                const labelId = sourceId ?? "ente";
                await saveUiSettings({
                    sourceLabels: { [labelId]: { name: nextName } },
                    sourceIcons: iconPatch(labelId, draftIcon),
                });
                onSaved?.({ name: nextName, iconId: draftIcon });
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
    }, [draftIcon, draftName, onDone, onSaved, source, sourceId]);

    return (
        <Stack
            component="form"
            onSubmit={(e) => {
                e.preventDefault();
                void save();
            }}
            sx={{ gap: 1.5, mt: 1.5, pl: { xs: 0, sm: 6 } }}
        >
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
            <Stack sx={{ gap: 0.75 }}>
                <Typography
                    component="p"
                    id={`datasource-icon-label-${source}`}
                    sx={{
                        m: 0,
                        fontSize: 12,
                        fontWeight: 600,
                        color: "text.muted",
                    }}
                >
                    {t("aw_datasource_edit_icon")}
                </Typography>
                <SourceIconPicker
                    source={source}
                    labelledBy={`datasource-icon-label-${source}`}
                    value={draftIcon}
                    onChange={setDraftIcon}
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
                    disabled={saving || !draftName.trim()}
                    // The label never changes and the box never resizes: the
                    // only thing that moves is the spinner inside it.
                    aria-busy={saving}
                    sx={saveButtonSx}
                >
                    {saving && <InlineSpinner />}
                    {t("aw_datasource_edit_save")}
                </FocusVisibleButton>
            </Stack>
        </Stack>
    );
};

/**
 * Store one source's logo without disturbing the others. `undefined` removes the
 * entry, which is how "use the built-in mark again" is spelled.
 *
 * `saveSettings` merges at the top level, so two sources edited one after the
 * other would leave only the last one's icon. Reading the current map and
 * writing it back whole keeps earlier choices, and a 409 from a write racing
 * another tab is retried once on the merged value.
 */
export async function writeSourceIcon(
    source: string,
    iconId: string | undefined,
) {
    const current = { ...(getUiSettings().sourceIcons ?? {}) };
    if (iconId) current[source] = iconId;
    else delete current[source];
    await saveUiSettings({ sourceIcons: current });
}

function iconPatch(source: string, iconId: string | undefined) {
    return iconId ? { [source]: iconId } : {};
}

/** Name plus the pen that opens `DataSourceEdit` for it. */
export const DataSourceEditButton: React.FC<{ onClick: () => void }> = ({
    onClick,
}) => (
    <FocusVisibleButton
        color="secondary"
        onClick={onClick}
        aria-label={t("aw_datasource_edit_title")}
        title={t("aw_datasource_edit_title")}
        sx={iconButtonSx}
    >
        <HugeiconsIcon icon={PencilEdit02Icon} size={15} strokeWidth={1.9} />
    </FocusVisibleButton>
);

/** Unbind, for a bound Ente source. An icon, so no label has to be shortened. */
export const DataSourceUnbindButton: React.FC<{
    onClick: () => void;
    disabled?: boolean;
}> = ({ onClick, disabled }) => (
    <FocusVisibleButton
        color="secondary"
        onClick={onClick}
        disabled={disabled}
        aria-label={t("aw_vault_unbind")}
        title={t("aw_vault_unbind")}
        sx={iconButtonSx}
    >
        <HugeiconsIcon icon={Delete02Icon} size={15} strokeWidth={1.9} />
    </FocusVisibleButton>
);

/**
 * Mark, name and status, the way both the list and the filter draw a source.
 * The title is the line that identifies the source and the sub-line is what sits
 * under it — the account for Ente, the count for the vault.
 */
export const DataSourceHeader: React.FC<{
    source: "kv" | "ente";
    name: string;
    kind: string;
    active?: boolean;
    markSrc?: string;
    end?: React.ReactNode;
}> = ({ source, name, kind, active = true, markSrc, end }) => (
    <Stack direction="row" sx={{ gap: 1.5, alignItems: "center", minWidth: 0 }}>
        <DataSourceIcon {...{ source, active, markSrc }} />
        <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
            <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 700 }}>
                {name}
            </Typography>
            <Typography noWrap sx={subLineSx}>
                {kind}
            </Typography>
        </Stack>
        {end}
    </Stack>
);

const subLineSx = {
    fontSize: 11.5,
    fontWeight: 500,
    color: "text.muted",
    lineHeight: "16px",
} as const;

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

/**
 * Fixed width, not `minWidth`: "Save" and the spinner-plus-"Save" state have to
 * occupy the same box, otherwise the row shuffles when the write starts.
 */
const saveButtonSx = (theme: Theme) => ({
    width: 96,
    minWidth: 0,
    height: 32,
    px: 1.5,
    borderRadius: "8px",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "none",
    whiteSpace: "nowrap",
    color: "#fff",
    backgroundColor: theme.vars.palette.accent.main,
    "&:hover": { filter: "brightness(1.08)" },
    "&.Mui-disabled": {
        color: "text.faint",
        backgroundColor: "fill.faint",
    },
    ...theme.applyStyles("dark", {
        color: "#000",
        backgroundColor: theme.vars.palette.accent.main,
    }),
});
