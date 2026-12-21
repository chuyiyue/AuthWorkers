import {
    countSourceBackups,
    setSourceMode,
    type SourceModeSwitch,
} from "@/services/auth-workers/vault/vault-session";
import type { EnteSourceMode } from "@/services/auth-workers/vault/types";
import { Button, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React, { useState } from "react";

/**
 * The one place a data source's mode is explained and changed.
 *
 * Two states, both named in the user's terms:
 *
 * - show only: read straight from Ente, never write a copy into this vault;
 * - back up to the vault: keep an encrypted copy in KV, partitioned by source.
 *
 * Switching away from a backup never deletes one on its own. If a backup exists
 * the switch expands into a question with both outcomes named, and the delete
 * path only runs after the second, explicit answer. The consequence of a switch
 * is stated in the status line, so the result is visible without a reload.
 */
export const SourceModeControl: React.FC<{
    sourceId: string;
    mode: EnteSourceMode;
    disabled?: boolean;
    onChanged: (mode: EnteSourceMode) => void;
    onError: (message: string) => void;
}> = ({ sourceId, mode, disabled, onChanged, onError }) => {
    const [askKeep, setAskKeep] = useState(false);
    const [busy, setBusy] = useState(false);
    const backups = countSourceBackups(sourceId);

    const apply = async (next: EnteSourceMode, choice?: SourceModeSwitch) => {
        setBusy(true);
        try {
            await setSourceMode({ sourceId, mode: next }, choice);
            setAskKeep(false);
            onChanged(next);
        } catch {
            onError(t("aw_source_mode_failed"));
        } finally {
            setBusy(false);
        }
    };

    const choose = (next: EnteSourceMode) => {
        if (next === mode) return;
        if (next === "display" && backups > 0) {
            setAskKeep(true);
            return;
        }
        void apply(next);
    };

    return (
        <Stack sx={{ gap: 1 }}>
            <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                <ModeButton
                    label={t("aw_source_mode_display")}
                    description={t("aw_source_mode_display_hint")}
                    selected={mode === "display"}
                    disabled={disabled || busy}
                    onClick={() => choose("display")}
                />
                <ModeButton
                    label={t("aw_source_mode_backup")}
                    description={t("aw_source_mode_backup_hint")}
                    selected={mode === "backup"}
                    disabled={disabled || busy}
                    onClick={() => choose("backup")}
                />
            </Stack>
            <Typography
                role="status"
                sx={{ fontSize: 12.5, fontWeight: 500, color: "text.muted" }}
            >
                {mode === "display"
                    ? t("aw_source_mode_display_status")
                    : t("aw_source_mode_backup_status", { count: backups })}
            </Typography>
            {askKeep && (
                <Stack
                    role="dialog"
                    aria-label={t("aw_source_mode_switch_title")}
                    sx={(theme) => ({
                        gap: 1,
                        p: 1.5,
                        borderRadius: "12px",
                        border: "1px solid",
                        borderColor: "stroke.faint",
                        backgroundColor: "background.paper",
                        ...theme.applyStyles("dark", {
                            backgroundColor: "#212121",
                        }),
                    })}
                >
                    <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>
                        {t("aw_source_mode_switch_title")}
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            lineHeight: "19px",
                            color: "text.muted",
                        }}
                    >
                        {t("aw_source_mode_switch_body", { count: backups })}
                    </Typography>
                    <Stack
                        direction="row"
                        sx={{ gap: 1, flexWrap: "wrap" }}
                    >
                        <Button
                            disabled={busy}
                            onClick={() => void apply("display", "keep")}
                        >
                            {t("aw_source_mode_keep")}
                        </Button>
                        <Button
                            disabled={busy}
                            sx={{ color: "critical.main" }}
                            onClick={() => void apply("display", "delete")}
                        >
                            {t("aw_source_mode_delete")}
                        </Button>
                        <Button
                            disabled={busy}
                            onClick={() => setAskKeep(false)}
                        >
                            {t("cancel")}
                        </Button>
                    </Stack>
                </Stack>
            )}
        </Stack>
    );
};

export const ModeButton: React.FC<{
    label: string;
    description: string;
    selected: boolean;
    disabled?: boolean;
    onClick: () => void;
}> = ({ label, description, selected, disabled, onClick }) => (
    <Button
        onClick={onClick}
        disabled={disabled}
        aria-pressed={selected}
        sx={(theme) => ({
            flex: "1 1 200px",
            minWidth: 0,
            height: "auto",
            p: 1.25,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 0.25,
            textAlign: "left",
            textTransform: "none",
            borderRadius: "12px",
            border: "1px solid",
            borderColor: selected ? "accent.main" : "stroke.faint",
            backgroundColor: selected
                ? "rgba(150, 16, 214, 0.08)"
                : "transparent",
            "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.04)" },
            ...theme.applyStyles("dark", {
                backgroundColor: selected
                    ? "rgba(199, 108, 255, 0.14)"
                    : "transparent",
                "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)" },
            }),
        })}
    >
        <Typography
            sx={{
                fontSize: 13,
                fontWeight: 700,
                color: selected ? "accent.main" : "text.base",
                lineHeight: "18px",
            }}
        >
            {label}
        </Typography>
        <Typography
            sx={{
                fontSize: 11.5,
                fontWeight: 500,
                color: "text.muted",
                lineHeight: "16px",
                whiteSpace: "normal",
            }}
        >
            {description}
        </Typography>
    </Button>
);
