import { generateOTPs, type Code } from "@/services/code";
import {
    Box,
    Stack,
    Typography,
    type SxProps,
    type Theme,
} from "@mui/material";
import React, { useCallback, useEffect, useState } from "react";
import {
    islandControlDark,
    islandControlLight,
    islandSurfaceLight,
} from "../AuthLayout";
import { codeCardRadius } from "./design";
import { CodeCopy, useCodeCopy } from "./CodeCopy";
import type { ReadonlyEntryView } from "./contract";
import { ReadonlyBadge } from "./DataSourcePieces";
import { IssuerIcon } from "./IssuerIcon";
import { Tags } from "./ui";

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
    const { copy, feedback } = useCodeCopy();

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

    if (errorMessage) {
        return (
            <Box sx={cardSurfaceSx(false)}>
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
        <Box sx={cardSurfaceSx(isPinned)}>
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
                        <Stack
                            direction="row"
                            sx={{
                                gap: 0.75,
                                alignItems: "center",
                                minWidth: 0,
                            }}
                        >
                            <Typography
                                noWrap
                                sx={{
                                    fontSize: 16,
                                    fontWeight: 600,
                                    lineHeight: "22px",
                                    letterSpacing: "-0.011em",
                                    minWidth: 0,
                                    flexShrink: 1,
                                }}
                            >
                                {code.issuer.trim()}
                            </Typography>
                            {!!tags.length && <Tags tags={tags} />}
                        </Stack>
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
                    <IssuerIcon issuer={code.issuer} size={28} />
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
                    <CodeCopy
                        value={otp}
                        copy={copy}
                        sx={{
                            fontFamily: '"Outfit Variable", Outfit, sans-serif',
                            fontSize: 32,
                            fontWeight: 700,
                            lineHeight: "38px",
                            letterSpacing: "0.02em",
                        }}
                    />
                    {code.type === "totp" && (
                        <CodeCopy kind="next" value={nextOTP} copy={copy} />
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
                </Stack>
            </Stack>
            {feedback}
        </Box>
    );
};

const cardSurfaceSx =
    (isPinned: boolean): SxProps<Theme> =>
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
        borderRadius: codeCardRadius,
        overflow: "hidden",
        backgroundColor: islandSurfaceLight,
        boxShadow: isPinned ? pinnedCardShadow : "none",
        transition:
            "background-color 150ms ease-in-out, box-shadow 150ms ease-in-out",
        "&.Mui-focusVisible": {
            outline: `2px solid ${progressColor}`,
            outlineOffset: "2px",
        },
        [theme.breakpoints.up("sm")]: { backgroundColor: islandControlLight },
        ...theme.applyStyles("dark", {
            backgroundColor: "#212121",
            [theme.breakpoints.up("sm")]: {
                backgroundColor: islandControlDark,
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
