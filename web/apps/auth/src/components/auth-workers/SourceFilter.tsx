import {
    ArrowDown01Icon,
    FilterHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    Menu,
    MenuItem,
    Stack,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useState } from "react";
import { islandControlDark, islandSurfaceLight } from "../AuthLayout";
import { DisabledNote, InfoHint } from "./primitives";

interface SourceFilterOption {
    id: string;
    label: string;
}

interface SourceFilterProps {
    value: string;
    onChange: (id: string) => void;
    sources: SourceFilterOption[];
    /**
     * When set, the control renders disabled and shows this reason. With a
     * single data source there is nothing to choose between, and a menu that
     * opens onto one item is worse than saying so.
     */
    disabledReason?: string;
}

/**
 * Source filter for the code grid. It opens downward and the selected item is
 * ticked on the right, following the app's own menu behaviour rather than the
 * platform default. The skeleton ships enabled-looking only when there is more
 * than one source; today there is one, so it is off with its reason attached.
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
        <Stack sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 1, sm: 0 }, gap: 0.5 }}>
            <Stack direction="row" sx={{ alignItems: "center", gap: 0.5 }}>
                <FocusVisibleButton
                    color="secondary"
                    disabled={disabled}
                    aria-disabled={disabled}
                    aria-haspopup={disabled ? undefined : "menu"}
                    aria-expanded={disabled ? undefined : !!anchorEl}
                    aria-label={t("aw_source_filter_label")}
                    onClick={(e) => setAnchorEl(e.currentTarget)}
                    startIcon={
                        <Box component="span" sx={{ display: "flex", ml: 0.5 }}>
                            <HugeiconsIcon
                                icon={FilterHorizontalIcon}
                                size={16}
                                strokeWidth={1.8}
                            />
                        </Box>
                    }
                    endIcon={
                        <Box component="span" sx={{ display: "flex", mr: 0.5 }}>
                            <HugeiconsIcon
                                icon={ArrowDown01Icon}
                                size={14}
                                strokeWidth={2}
                            />
                        </Box>
                    }
                    sx={filterButtonSx}
                >
                    {selected?.label ?? t("aw_source_all")}
                </FocusVisibleButton>
                {disabled && (
                    <InfoHint text={t("aw_source_filter_single_reason")} />
                )}
            </Stack>
            {disabled && disabledReason && (
                <DisabledNote reason={disabledReason} />
            )}
            <Menu
                anchorEl={anchorEl}
                open={!!anchorEl}
                onClose={() => setAnchorEl(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
                transformOrigin={{ vertical: "top", horizontal: "left" }}
                slotProps={{
                    paper: {
                        sx: (theme) => ({
                            mt: 0.5,
                            minWidth: 200,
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
                        onClick={() => {
                            onChange(source.id);
                            setAnchorEl(null);
                        }}
                        sx={{ gap: 1, fontSize: 14, fontWeight: 600 }}
                    >
                        <Box sx={{ flex: 1 }}>{source.label}</Box>
                        {source.id == value && <TickMark />}
                    </MenuItem>
                ))}
            </Menu>
        </Stack>
    );
};

const TickMark: React.FC = () => (
    <Typography component="span" aria-hidden sx={{ fontSize: 14 }}>
        ✓
    </Typography>
);

const filterButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 1.5,
    borderRadius: "10px",
    fontSize: 13,
    fontWeight: 600,
    color: "text.base",
    textTransform: "none",
    backgroundColor: islandSurfaceLight,
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-disabled": { color: "text.faint" },
    ...theme.applyStyles("dark", {
        backgroundColor: islandControlDark,
        "&:hover": { backgroundColor: "#2b2b2b" },
    }),
});
