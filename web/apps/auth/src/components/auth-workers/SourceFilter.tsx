import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { Box, Menu, MenuItem, Stack } from "@mui/material";
import { AppButton } from "./ui";
import { t } from "i18next";
import React, { useState } from "react";
import { islandSurfaceLight } from "../AuthLayout";
import { DataSourceIcon } from "./DataSourceIdentity";

export interface SourceFilterOption {
    /** `all` is the aggregate; the rest are real sources. */
    id: string;
    label: string;
    /** Chosen logo for this source, so the menu matches the list. */
    markSrc?: string;
    /**
     * Set when this source cannot be selected yet. The option stays visible and
     * says why, instead of disappearing and leaving the user to wonder.
     */
    disabledReason?: string;
}

interface SourceFilterProps {
    value: string;
    onChange: (id: string) => void;
    sources: SourceFilterOption[];
    /**
     * When set, the whole control renders disabled and shows this reason. Used
     * where only one source exists, so a menu would open onto a single item.
     */
    disabledReason?: string;
    /** Which edge the selected mark sits on. */
    align?: "start" | "end";
}

/**
 * Source filter. The selected source's mark and name are in the button, and
 * every option carries its own mark, so the two sources are told apart by shape
 * before the label is read. A long explanation lives in the button's tooltip
 * only: repeating it under the control was the duplication Roye flagged.
 */
export const SourceFilter: React.FC<SourceFilterProps> = ({
    value,
    onChange,
    sources,
    disabledReason,
}) => {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const disabled = !!disabledReason;

    const selected = sources.find((s) => s.id == value) ?? sources[0];

    return (
        <Stack sx={{ gap: 0.5 }}>
            <Stack direction="row" sx={{ alignItems: "center", gap: 0.5 }}>
                <AppButton
                    data-testid="source-filter"
                    disabled={disabled}
                    aria-haspopup={disabled ? undefined : "menu"}
                    aria-expanded={disabled ? undefined : !!anchorEl}
                    aria-label={t("aw_source_filter_label")}
                    title={disabledReason ?? selected?.label}
                    onClick={(event) => setAnchorEl(event.currentTarget)}
                    label={selected?.label ?? t("aw_source_all")}
                    endIcon={ArrowDown01Icon}
                    sx={{ maxWidth: { xs: 112, sm: 220 } }}
                />
            </Stack>
            <Menu
                anchorEl={anchorEl}
                open={!!anchorEl}
                onClose={() => setAnchorEl(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
                transformOrigin={{ vertical: "top", horizontal: "left" }}
                marginThreshold={8}
                slotProps={{
                    paper: {
                        sx: (theme) => ({
                            mt: 0.5,
                            minWidth: {
                                xs: "min(240px, calc(100vw - 24px))",
                                sm: 240,
                            },
                            maxWidth: "calc(100vw - 24px)",
                            borderRadius: "12px",
                            border: "1px solid",
                            borderColor: "stroke.faint",
                            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.12)",
                            backgroundImage: "none",
                            backgroundColor: islandSurfaceLight,
                            ...theme.applyStyles("dark", {
                                backgroundColor: "#212121",
                            }),
                        }),
                    },
                }}
            >
                {sources.map((source) => (
                    <MenuItem
                        key={source.id}
                        selected={source.id == value}
                        disabled={!!source.disabledReason}
                        onClick={() => {
                            if (source.disabledReason) return;
                            onChange(source.id);
                            setAnchorEl(null);
                        }}
                        sx={{
                            gap: 1,
                            fontSize: 14,
                            fontWeight: 600,
                            "& .MuiListItemText-secondary": { fontSize: 11.5 },
                        }}
                    >
                        {source.id == "all" ? (
                            <Box
                                aria-hidden
                                sx={{
                                    width: 20,
                                    height: 20,
                                    flexShrink: 0,
                                    borderRadius: "6px",
                                    backgroundColor: "fill.faint",
                                }}
                            />
                        ) : (
                            <DataSourceIcon
                                source={source.id === "kv" ? "kv" : "ente"}
                                size="inline"
                                active={!source.disabledReason}
                                markSrc={source.markSrc}
                            />
                        )}
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Box sx={{ display: "block" }}>{source.label}</Box>
                            {source.disabledReason && (
                                <Box
                                    component="span"
                                    sx={{
                                        display: "block",
                                        fontSize: 11,
                                        fontWeight: 500,
                                        color: "text.faint",
                                    }}
                                >
                                    {source.disabledReason}
                                </Box>
                            )}
                        </Box>
                        {source.id == value && <TickMark />}
                    </MenuItem>
                ))}
            </Menu>
        </Stack>
    );
};

const TickMark: React.FC = () => (
    <Box
        component="span"
        aria-hidden
        sx={{ fontSize: 13, color: "accent.main", fontWeight: 700 }}
    >
        ✓
    </Box>
);
