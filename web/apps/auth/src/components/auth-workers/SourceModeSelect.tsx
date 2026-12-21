import type { SourceMode } from "@/services/auth-workers/vault/types";
import { ArrowDown01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Menu, MenuItem, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useState } from "react";

/**
 * A source's write policy, as one dropdown with two plain choices:
 *
 * - **只展示 / Show only** — its codes appear on the vault screen and nothing is
 *   copied into this deployment;
 * - **同步给保险库 / Sync to vault** — its codes are copied into the vault, which
 *   is what the backup and the export read.
 *
 * The wording is the two-way choice Roye asked for; the explanation sits in the
 * menu item's second line once, not under the control. The control keeps the
 * same height as the other row actions so a list of sources lines up.
 */
export const SourceModeSelect: React.FC<{
    value: SourceMode;
    onChange: (mode: SourceMode) => void;
    disabled?: boolean;
    /** Set where the mode is fixed (this deployment's own vault). */
    lockedReason?: string;
}> = ({ value, onChange, disabled, lockedReason }) => {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const locked = !!lockedReason;
    const close = () => setAnchorEl(null);

    return (
        <>
            <FocusVisibleButton
                color="secondary"
                data-testid={locked ? undefined : "source-mode"}
                disabled={disabled || locked}
                aria-haspopup={locked ? undefined : "menu"}
                aria-expanded={locked ? undefined : !!anchorEl}
                aria-label={t("aw_datasource_mode_label", {
                    mode: labelFor(value),
                })}
                onClick={(e) => setAnchorEl(e.currentTarget)}
                endIcon={
                    <Box component="span" sx={{ display: "flex", mr: 0.75 }}>
                        <HugeiconsIcon
                            icon={ArrowDown01Icon}
                            size={13}
                            strokeWidth={2}
                        />
                    </Box>
                }
                sx={modeButtonSx}
            >
                {labelFor(value)}
            </FocusVisibleButton>
            <Menu
                anchorEl={anchorEl}
                open={!!anchorEl}
                onClose={close}
                // Opens below the trigger, right edges aligned so the menu grows
                // leftwards on a phone and can never leave the viewport. The
                // paper width is capped against the viewport as a second guard.
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                marginThreshold={8}
                slotProps={{
                    paper: {
                        sx: (theme) => ({
                            mt: 0.5,
                            minWidth: {
                                xs: "min(260px, calc(100vw - 24px))",
                                sm: 240,
                            },
                            maxWidth: "calc(100vw - 24px)",
                            borderRadius: "12px",
                            border: "1px solid",
                            borderColor: "stroke.faint",
                            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.12)",
                            backgroundImage: "none",
                            backgroundColor: "#fff",
                            ...theme.applyStyles("dark", {
                                backgroundColor: "#212121",
                            }),
                        }),
                    },
                }}
            >
                {(["display", "mirror"] as const).map((mode) => (
                    <MenuItem
                        key={mode}
                        selected={mode === value}
                        onClick={() => {
                            close();
                            if (mode !== value) onChange(mode);
                        }}
                        sx={{
                            gap: 1,
                            alignItems: "center",
                            justifyContent: "space-between",
                            py: 1,
                            fontSize: 13.5,
                            fontWeight: 600,
                        }}
                    >
                        <Box
                            sx={{
                                display: "flex",
                                flexDirection: "column",
                                flex: 1,
                                minWidth: 0,
                            }}
                        >
                            <Typography
                                sx={{ fontSize: 13.5, fontWeight: 600 }}
                            >
                                {labelFor(mode)}
                            </Typography>
                            <Typography
                                sx={{
                                    fontSize: 11.5,
                                    fontWeight: 500,
                                    lineHeight: "16px",
                                    color: "text.muted",
                                    whiteSpace: "normal",
                                }}
                            >
                                {descriptionFor(mode)}
                            </Typography>
                        </Box>
                        <Box
                            aria-hidden
                            sx={{
                                display: "flex",
                                width: 16,
                                ml: 1,
                                flexShrink: 0,
                                justifyContent: "flex-end",
                                color: "accent.main",
                            }}
                        >
                            {mode === value && (
                                <HugeiconsIcon
                                    icon={Tick02Icon}
                                    size={15}
                                    strokeWidth={2.6}
                                />
                            )}
                        </Box>
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
};

const labelFor = (mode: SourceMode) =>
    mode === "display"
        ? t("aw_datasource_mode_display")
        : t("aw_datasource_mode_mirror");

const descriptionFor = (mode: SourceMode) =>
    mode === "display"
        ? t("aw_datasource_mode_display_body")
        : t("aw_datasource_mode_mirror_body");

const modeButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 30,
    px: 1.25,
    flexShrink: 0,
    borderRadius: "8px",
    fontSize: 12,
    fontWeight: 600,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "fill.faint",
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-disabled": { color: "text.faint", backgroundColor: "transparent" },
    "& .MuiButton-endIcon": { ml: 0.5 },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 1,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: "#262626",
        "&:hover": { backgroundColor: "#2f2f2f" },
    }),
});
