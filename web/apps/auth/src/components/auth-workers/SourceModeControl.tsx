import type { SourceMode } from "@/services/auth-workers/vault/types";
import {
    getSyncEntries,
    setProviderMode,
} from "@/services/auth-workers/vault/vault-session";
import { Button, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React, { useState } from "react";

/**
 * The one place a data source's mode is explained and changed.
 *
 * Two states, both named in the user's terms:
 *
 * - show only: read straight from Ente, never write a copy into this vault;
 * - sync to the vault: keep an encrypted copy in KV, partitioned by source.
 *
 * Switching away from a backup never deletes one on its own: the switch only
 * changes the mode, and the copies already in KV stay until the user deletes
 * them. The consequence of a switch is stated in the status line, so the result
 * is visible without a reload.
 */
export const SourceModeControl: React.FC<{
    sourceId: string;
    mode: SourceMode;
    disabled?: boolean;
    onChanged: (mode: SourceMode) => void;
    onError: (message: string) => void;
}> = ({ sourceId, mode, disabled, onChanged, onError }) => {
    const [busy, setBusy] = useState(false);
    const backups = getSyncEntries().filter(
        ({ entry }) => entry.sourceId === sourceId && entry.syncWithEnte,
    ).length;

    const apply = async (next: SourceMode) => {
        setBusy(true);
        try {
            await setProviderMode(sourceId, next);
            onChanged(next);
        } catch {
            onError(t("aw_datasource_mode_failed"));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack sx={{ gap: 1 }}>
            <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                <ModeButton
                    label={t("aw_datasource_mode_display")}
                    description={t("aw_datasource_mode_display_body")}
                    selected={mode === "display"}
                    disabled={disabled || busy}
                    onClick={() => void apply("display")}
                />
                <ModeButton
                    label={t("aw_datasource_mode_mirror")}
                    description={t("aw_datasource_mode_mirror_body")}
                    selected={mode === "mirror"}
                    disabled={disabled || busy}
                    onClick={() => void apply("mirror")}
                />
            </Stack>
            <Typography
                role="status"
                sx={{ fontSize: 12.5, fontWeight: 500, color: "text.muted" }}
            >
                {mode === "display"
                    ? t("aw_datasource_mode_display_status")
                    : t("aw_datasource_mode_mirror_status", { count: backups })}
            </Typography>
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
