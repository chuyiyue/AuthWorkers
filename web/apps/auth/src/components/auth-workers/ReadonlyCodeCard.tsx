import { generateOTPs, type Code } from "@/services/code";
import { prettyFormatCode } from "@/utils/format";
import { AlertCircleIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    ButtonBase,
    Snackbar,
    Stack,
    Typography,
    type SxProps,
    type Theme,
} from "@mui/material";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import {
    islandControlDark,
    islandControlLight,
    islandSurfaceLight,
} from "../AuthLayout";
import type { ReadonlyEntryView } from "./contract";
import { ReadonlyBadge } from "./DataSourcePieces";

/**
 * Read-only counterpart of upstream's `CodeCard`. It keeps the card surface,
 * the validity bar, the countdown, the formatted code and the copy interaction,
 * and adds two things the read-only data source requires:
 *
 * - a visible "read-only" marker, because editing and deleting are refused
 *   rather than merely unavailable;
 * - tags, which upstream keeps in the mobile app only.
 *
 * Tags render below the account line instead of replacing it, so the card
 * height changes only by the height of one small chip row.
 */
interface ReadonlyCodeCardProps {
    code: Code;
    timeOffset: number;
    entry: ReadonlyEntryView;
}

const progressColor = "#722ed1";
const progressWarningColor = "#ffa500";

const pinnedCardShadow =
    "0 7px 2px #00000008, 0 4px 2px #00000017, 0 1px 1px #00000029, 0 0 1px #0000002e";

export const ReadonlyCodeCard: React.FC<ReadonlyCodeCardProps> = ({
    code,
    timeOffset,
    entry,
}) => {
    const [otp, setOtp] = useState("");
    const [nextOTP, setNextOTP] = useState("");
    const [errorMessage, setErrorMessage] = useState("");
    const [copyStatus, setCopyStatus] = useState<"copied" | "failed">();

    const regen = useCallback(() => {
        try {
            const [m, n] = generateOTPs(code, timeOffset);
            setOtp(m);
            setNextOTP(n);
        } catch (e) {
            setErrorMessage(e instanceof Error ? e.message : String(e));
        }
    }, [code, timeOffset]);

    useEffect(() => {
        regen();

        const periodMs = code.period * 1000;
        const timeToNextCode =
            periodMs - ((Date.now() + timeOffset) % periodMs);

        let interval: ReturnType<typeof setInterval> | undefined;
        const timeout = setTimeout(() => {
            regen();
            interval = setInterval(regen, periodMs);
        }, timeToNextCode);

        return () => {
            clearTimeout(timeout);
            if (interval) clearInterval(interval);
        };
    }, [code, timeOffset, regen]);

    useEffect(() => {
        if (!copyStatus) return;
        const timeout = setTimeout(
            () => setCopyStatus(undefined),
            copyStatus === "failed" ? 3000 : 1500,
        );
        return () => clearTimeout(timeout);
    }, [copyStatus]);

    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(otp);
            setCopyStatus("copied");
        } catch (e) {
            log.error("Failed to copy code", e);
            setCopyStatus("failed");
        }
    };

    if (errorMessage) {
        return (
            <Box sx={cardSurfaceSx(false, false)}>
                <Stack sx={{ p: 2, gap: 1 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 600 }}>
                        {code.issuer}
                    </Typography>
                    <Typography variant="small" sx={{ color: "critical.main" }}>
                        {errorMessage}
                    </Typography>
                </Stack>
            </Box>
        );
    }

    const isPinned = entry.pinned;
    const tags = entry.tags ?? [];

    return (
        <ButtonBase
            onClick={() => void copyCode()}
            sx={cardSurfaceSx(isPinned, true)}
            aria-label={[
                code.issuer,
                code.account,
                prettyFormatCode(otp),
                t("aw_readonly_badge"),
            ]
                .filter((s) => !!s)
                .join(", ")}
        >
            {isPinned && <PinnedBadge />}
            <Box
                sx={{
                    position: "relative",
                    zIndex: 1,
                    height: "3px",
                    width: "100%",
                }}
            >
                <CodeValidityBar {...{ code, timeOffset }} />
            </Box>
            <Stack sx={{ width: "100%", pt: 2.25, pb: 2.25, px: 2.5 }}>
                <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
                    <Stack sx={{ flex: 1, minWidth: 0 }}>
                        <Typography
                            noWrap
                            sx={{
                                fontSize: 16,
                                fontWeight: 600,
                                lineHeight: "22px",
                                letterSpacing: "-0.011em",
                            }}
                        >
                            {code.issuer.trim()}
                        </Typography>
                        <Typography
                            noWrap
                            sx={{
                                fontSize: 13,
                                fontWeight: 500,
                                lineHeight: "18px",
                                color: "text.muted",
                                minHeight: "18px",
                            }}
                        >
                            {code.account?.trim() ?? ""}
                        </Typography>
                    </Stack>
                    <IssuerAvatar issuer={code.issuer} />
                </Stack>
                <Stack
                    direction="row"
                    sx={{
                        mt: 2,
                        gap: 1,
                        flexWrap: "wrap",
                        alignItems: "flex-end",
                        justifyContent: "space-between",
                    }}
                >
                    <Typography
                        sx={{
                            whiteSpace: "nowrap",
                            fontFamily: '"Outfit Variable", Outfit, sans-serif',
                            fontSize: 32,
                            fontWeight: 700,
                            lineHeight: "38px",
                            fontVariantNumeric: "tabular-nums",
                            letterSpacing: "0.02em",
                        }}
                    >
                        {prettyFormatCode(otp)}
                    </Typography>
                    {copyStatus ? (
                        <Stack
                            role="status"
                            direction="row"
                            sx={{
                                gap: 0.5,
                                alignItems: "center",
                                color:
                                    copyStatus === "failed"
                                        ? "critical.main"
                                        : progressColor,
                                fontSize: 14,
                                fontWeight: 600,
                                pb: "4px",
                            }}
                        >
                            <HugeiconsIcon
                                icon={
                                    copyStatus === "failed"
                                        ? AlertCircleIcon
                                        : Tick02Icon
                                }
                                size={18}
                                strokeWidth={2.5}
                            />
                            {copyStatus === "failed"
                                ? t("auth_copy_code_failed")
                                : t("copied")}
                        </Stack>
                    ) : (
                        <Stack sx={{ ml: "auto", alignItems: "flex-end" }}>
                            <Typography
                                sx={{
                                    fontSize: 12,
                                    fontWeight: 500,
                                    lineHeight: "16px",
                                    color: "text.faint",
                                }}
                            >
                                {t("auth_next")}
                            </Typography>
                            <Typography
                                noWrap
                                sx={{
                                    fontSize: 14,
                                    fontWeight: 500,
                                    color: "text.faint",
                                    lineHeight: "18px",
                                    fontVariantNumeric: "tabular-nums",
                                }}
                            >
                                {prettyFormatCode(nextOTP)}
                            </Typography>
                        </Stack>
                    )}
                </Stack>
                <Stack
                    direction="row"
                    sx={{
                        mt: 1.5,
                        gap: 1,
                        alignItems: "center",
                        flexWrap: "wrap",
                    }}
                >
                    <ReadonlyBadge />
                    {tags.map((tag) => (
                        <TagChip key={tag} label={tag} />
                    ))}
                </Stack>
            </Stack>
            <Snackbar
                open={copyStatus == "failed"}
                message={t("auth_copy_code_failed")}
                autoHideDuration={3000}
            />
        </ButtonBase>
    );
};

const TagChip: React.FC<{ label: string }> = ({ label }) => (
    <Box
        component="span"
        sx={(theme) => ({
            px: 0.75,
            py: 0.25,
            borderRadius: "6px",
            fontSize: 11,
            fontWeight: 600,
            lineHeight: "16px",
            color: "text.muted",
            backgroundColor: islandControlLight,
            ...theme.applyStyles("dark", {
                backgroundColor: islandControlDark,
            }),
        })}
    >
        {label}
    </Box>
);

const cardSurfaceSx =
    (isPinned: boolean, isClickable: boolean): SxProps<Theme> =>
    (theme) => ({
        position: "relative",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        justifyContent: "flex-start",
        textAlign: "left",
        font: "inherit",
        color: "text.base",
        borderRadius: "20px",
        overflow: "hidden",
        backgroundColor: islandSurfaceLight,
        boxShadow: isPinned ? pinnedCardShadow : "none",
        transition:
            "background-color 150ms ease-in-out, box-shadow 150ms ease-in-out",
        "&.Mui-focusVisible": {
            outline: `2px solid ${progressColor}`,
            outlineOffset: "2px",
        },
        ...(isClickable && { "&:hover": { backgroundColor: "#fafafa" } }),
        [theme.breakpoints.up("sm")]: {
            backgroundColor: islandControlLight,
            ...(isClickable && { "&:hover": { backgroundColor: "#ececec" } }),
        },
        ...theme.applyStyles("dark", {
            backgroundColor: "#212121",
            ...(isClickable && { "&:hover": { backgroundColor: "#282828" } }),
            [theme.breakpoints.up("sm")]: {
                backgroundColor: islandControlDark,
                ...(isClickable && {
                    "&:hover": { backgroundColor: "#1b1b1b" },
                }),
            },
        }),
    });

const PinnedBadge: React.FC = () => (
    <>
        <Box
            sx={{
                position: "absolute",
                top: 0,
                right: 0,
                width: 39,
                height: 39,
                clipPath: "polygon(0 0, 100% 0, 100% 100%)",
                backgroundColor: progressColor,
            }}
        />
        <Box
            component="img"
            src="/images/pin-card.svg"
            alt=""
            draggable={false}
            sx={{
                position: "absolute",
                top: 6,
                right: 6,
                zIndex: 2,
                width: 12,
                height: 12,
                filter: "brightness(0) invert(1)",
                pointerEvents: "none",
            }}
        />
    </>
);

const avatarColors = [
    "#f0364c",
    "#6aa82b",
    "#d94fb6",
    "#5048d8",
    "#8b3ff2",
    "#2f7ff2",
    "#16b0c4",
    "#2ea053",
    "#f07a2a",
    "#d9a21b",
];

/**
 * A local, deterministic initial avatar. No issuer icon is looked up remotely:
 * the colour and letter come from the issuer string alone.
 */
const IssuerAvatar: React.FC<{ issuer: string }> = ({ issuer }) => {
    const title = issuer.trim();
    if (!title) return null;

    let hash = 0;
    for (let i = 0; i < title.length; i++)
        hash = (hash * 31 + title.charCodeAt(i)) | 0;
    const color = avatarColors[Math.abs(hash) % avatarColors.length];

    return (
        <Box
            aria-hidden
            sx={{
                flexShrink: 0,
                width: 28,
                height: 28,
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: color,
                color: "#fff",
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1,
                textBox: "trim-both cap alphabetic",
            }}
        >
            {title.charAt(0).toUpperCase()}
        </Box>
    );
};

const CodeValidityBar: React.FC<{ code: Code; timeOffset: number }> = ({
    code,
    timeOffset,
}) => {
    const isCounterBased = code.type == "hotp";
    const [progress, setProgress] = useState(isCounterBased ? 1 : 0);

    useEffect(() => {
        if (isCounterBased) return;
        const periodMs = code.period * 1000;
        const advance = () => {
            const elapsed = (Date.now() + timeOffset) % periodMs;
            setProgress((periodMs - elapsed) / periodMs);
        };
        advance();
        const ticker = setInterval(advance, 16);
        return () => clearInterval(ticker);
    }, [code, timeOffset, isCounterBased]);

    return (
        <Box
            sx={{
                height: "100%",
                width: `${progress * 100}%`,
                backgroundColor:
                    progress > 0.4 ? progressColor : progressWarningColor,
            }}
        />
    );
};
