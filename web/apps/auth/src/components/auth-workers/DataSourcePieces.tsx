import { CloudIcon, PlugIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React from "react";
import type { EnteReadonlyState } from "./contract";

/**
 * One line that answers "where do these codes come from". The status label is
 * derived from the read-only state, so the same component works on the welcome
 * screen, the data source list and (once it lands) the sync widget header.
 */
interface ReadonlyStatusChipProps {
    state: EnteReadonlyState;
    label?: string;
}

const toneFor = (state: EnteReadonlyState) => {
    switch (state) {
        case "ready":
            return { color: "#12b76a", label: t("aw_state_ready") };
        case "syncing":
        case "authenticating":
            return { color: "#f79009", label: t("aw_state_syncing") };
        case "session-expired":
            return { color: "#f04438", label: t("aw_state_session_expired") };
        case "error":
            return { color: "#f04438", label: t("aw_state_error") };
        default:
            return { color: "text.faint", label: t("aw_state_disconnected") };
    }
};

export const ReadonlyStatusChip: React.FC<ReadonlyStatusChipProps> = ({
    state,
    label,
}) => {
    const tone = toneFor(state);
    return (
        <Stack
            component="span"
            direction="row"
            sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: 0.75,
                px: 1,
                py: 0.5,
                borderRadius: "999px",
                typography: "mini",
                fontWeight: 600,
                lineHeight: "16px",
                color: "text.muted",
                backgroundColor: "fill.faint",
            }}
        >
            <Box
                component="span"
                aria-hidden
                sx={{
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    flexShrink: 0,
                    backgroundColor: tone.color,
                }}
            />
            {label ?? tone.label}
        </Stack>
    );
};

interface DataSourceIconProps {
    connected: boolean;
}

export const DataSourceIcon: React.FC<DataSourceIconProps> = ({
    connected,
}) => (
    <Box
        aria-hidden
        sx={(theme) => ({
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 40,
            height: 40,
            flexShrink: 0,
            borderRadius: 1,
            color: connected ? "accent.main" : "text.faint",
            backgroundColor: connected
                ? "rgba(150, 16, 214, 0.09)"
                : "fill.faint",
            ...theme.applyStyles("dark", {
                backgroundColor: connected
                    ? "rgba(199, 108, 255, 0.16)"
                    : "fill.faint",
            }),
        })}
    >
        <HugeiconsIcon
            icon={connected ? CloudIcon : PlugIcon}
            size={20}
            strokeWidth={1.8}
        />
    </Box>
);

/**
 * Explains the read-only rule once, in words, wherever entries are listed. It
 * is a single sentence because it repeats on several screens.
 */
export const ReadonlyBadge: React.FC = () => (
    <Typography
        component="span"
        sx={{
            typography: "mini",
            fontWeight: "medium",
            letterSpacing: "0.02em",
            textTransform: "uppercase",
            color: "text.faint",
            whiteSpace: "nowrap",
        }}
    >
        {t("aw_readonly_badge")}
    </Typography>
);
