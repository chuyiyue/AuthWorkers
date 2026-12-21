import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography, type Theme } from "@mui/material";
import React from "react";
import {
    fullStamp,
    syncBubbleColor,
    syncBubbleText,
    type SyncSummary,
} from "./sync-badges";

/**
 * The sync bubble: one dot and one line, "Synced · 3 codes · 09:41".
 *
 * It is a `span` with `aria-live="polite"`, so a screen reader hears the state
 * change without the layout moving for everyone else. The width follows the
 * text instead of a fixed `minWidth`: stacking state and count in a narrow box
 * is what made two lines collide on a phone. The timestamp stays in the tooltip
 * on a phone, where the row has no room for it, and is drawn inline once there
 * is a desktop row to hold it.
 */
export const SyncStatusBubble: React.FC<{ summary: SyncSummary }> = ({
    summary,
}) => {
    const [state, ...rest] = syncBubbleText(summary);
    const color = syncBubbleColor(summary.state);
    // `syncBubbleText` always puts the time last; hiding it with CSS keeps the
    // same markup at both sizes.
    const timeIndex = summary.at === undefined ? -1 : rest.length - 1;
    return (
        <Stack
            component="span"
            direction="row"
            aria-live="polite"
            title={summary.at === undefined ? undefined : fullStamp(summary.at)}
            sx={(theme) => bubbleSx(theme, summary.state, color)}
        >
            <Box
                component="span"
                aria-hidden
                sx={dotSx(color, summary.state)}
            />
            <Typography
                component="span"
                sx={{
                    display: "inline-flex",
                    alignItems: "baseline",
                    minWidth: 0,
                    fontSize: 11,
                    fontWeight: 600,
                    lineHeight: "16px",
                    color: "text.muted",
                    whiteSpace: "nowrap",
                }}
            >
                <Box
                    component="span"
                    sx={{ fontWeight: 700, color: "text.base" }}
                >
                    {state}
                </Box>
                {rest.map((line, index) => (
                    <Box
                        component="span"
                        key={`${index}-${line}`}
                        sx={{
                            ...(index === timeIndex && {
                                display: { xs: "none", sm: "inline" },
                            }),
                        }}
                    >
                        <Box
                            component="span"
                            aria-hidden
                            sx={{ mx: 0.5, color: "text.faint" }}
                        >
                            ·
                        </Box>
                        {line}
                    </Box>
                ))}
            </Typography>
        </Stack>
    );
};

/**
 * The one-line variant, for places that have no room for three lines (the
 * filter menu, the onboarding row): dot plus `Synced · 12 · 09:41`.
 */
export const SyncStatusChip: React.FC<{ summary: SyncSummary }> = ({
    summary,
}) => {
    const [state, ...rest] = syncBubbleText(summary);
    const color = syncBubbleColor(summary.state);
    return (
        <Stack
            component="span"
            direction="row"
            title={summary.at === undefined ? undefined : fullStamp(summary.at)}
            sx={(theme) => ({
                display: "inline-flex",
                alignItems: "center",
                gap: 0.75,
                px: 1,
                height: 22,
                maxWidth: "100%",
                borderRadius: "999px",
                backgroundColor: "fill.faint",
                ...theme.applyStyles("dark", { backgroundColor: "#2b2b2b" }),
            })}
        >
            <Box
                component="span"
                aria-hidden
                sx={dotSx(color, summary.state)}
            />
            <Typography
                component="span"
                noWrap
                sx={{ fontSize: 11, fontWeight: 600, color: "text.muted" }}
            >
                {[state, ...rest].join(" · ")}
            </Typography>
        </Stack>
    );
};

/** Spinner shown inside a button while that button's action is running. */
export const InlineSpinner: React.FC<{ size?: number }> = ({ size = 12 }) => (
    <Box
        component="span"
        aria-hidden
        className="aw-inline-spinner"
        sx={{ display: "flex", mr: 0.75, ml: -0.25, color: "inherit" }}
    >
        <HugeiconsIcon
            icon={Loading03Icon}
            size={size}
            strokeWidth={2.2}
            style={{ animation: "aw-spin 900ms linear infinite" }}
        />
    </Box>
);

const dotSx = (color: string, state: SyncSummary["state"]) => ({
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: "50%",
    backgroundColor: color,
    ...(state == "syncing" && {
        animation: "aw-pulse 1.2s ease-in-out infinite",
    }),
});

const bubbleSx = (
    theme: Theme,
    state: SyncSummary["state"],
    color: string,
) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 0.75,
    flexShrink: 0,
    minWidth: 0,
    maxWidth: "100%",
    px: 1,
    height: 24,
    borderRadius: "999px",
    border: "1px solid",
    borderColor: state == "failed" ? `${color}55` : "stroke.faint",
    backgroundColor: state == "failed" ? `${color}0f` : "fill.faint",
    ...theme.applyStyles("dark", {
        backgroundColor: state == "failed" ? `${color}1a` : "#262626",
    }),
});

/**
 * Keyframes for the spinner and the syncing dot. MUI's `GlobalStyles` is not
 * mounted here, so they are declared inline on the component that owns the
 * animation and skipped entirely under `prefers-reduced-motion`.
 */
export const SyncAnimations: React.FC = () => (
    <style>{`
@media (prefers-reduced-motion: no-preference) {
    @keyframes aw-spin { to { transform: rotate(360deg); } }
    @keyframes aw-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
}
@media (prefers-reduced-motion: reduce) {
    .aw-inline-spinner svg { animation: none !important; }
}
`}</style>
);
