import { codeFromVaultEntry } from "@/services/auth-workers/vault/otpauth";
import type { VaultEntry } from "@/services/auth-workers/vault/types";
import { getUiSettings } from "@/services/auth-workers/vault/ui-session";
import { generateOTPs } from "@/services/code";
import { prettyFormatCode } from "@/utils/format";
import {
    AlertCircleIcon,
    ArrowRightDoubleIcon,
    Copy01Icon,
    Delete02Icon,
    MoreHorizontalIcon,
    PencilEdit01Icon,
    Pin02Icon,
    Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    Divider,
    Menu,
    MenuItem,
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
import { DataSourceIcon } from "./DataSourceIdentity";
import {
    codeLayouts,
    rowMinHeight,
    rowVisibleTagCount,
    type CodeLayout,
} from "./design";
import { IssuerIcon } from "./IssuerIcon";
import { AppButton, Tags, ToolButton } from "./ui";
import { sourceIconSrc } from "./source-icons";

/**
 * One vault entry, drawn as the code card this app already uses: issuer and
 * account on top, the code in tabular figures with a copy affordance, the
 * validity bar along the top edge, tags underneath.
 *
 * Differences from the read-only card, all of them because this source is
 * writable:
 *
 * - the card is not a single button. Copying is its own button, so pinning,
 *   editing and deleting are not hidden behind a long-press or a modal;
 * - HOTP entries get a "next code" action, and the counter that action spends
 *   is persisted by the Worker, not by this component;
 * - the copy result is announced in place for the same duration the clipboard
 *   confirm lasts elsewhere in the app.
 *
 * One card, three layouts (see `codeLayouts` in `design.ts`): `grid` and
 * `large` are the same card at two sizes, and `list` folds it into one compact
 * row — the same actions, the same validity bar, the same menu, only placed
 * where a wide, short row has room for them.
 */
interface VaultCodeCardProps {
    entry: VaultEntry;
    /** Which layout draws this code; `grid` when the screen does not say. */
    layout?: CodeLayout;
    /**
     * Every source this code is visible through. One entry in two sources is
     * drawn once with both marks side by side; the storage keeps both copies.
     */
    sourceIds?: string[];
    /** How many stored entries were merged into this card; 0 or 1 means one. */
    sharedCount?: number;
    timeOffset: number;
    onEdit: (entry: VaultEntry) => void;
    onDelete: (entry: VaultEntry) => void;
    onTogglePin: (entry: VaultEntry) => void;
    onAdvanceCounter: (entry: VaultEntry) => Promise<void>;
    /** True while a counter advance is in flight, so the button cannot double-spend. */
    isAdvancing: boolean;
}

/**
 * The source marks for one code. One source draws one mark exactly where it used
 * to be; two or more draw them together, so a merged card shows that both
 * sources hold this code without hiding which one is being edited.
 */
const progressColor = "#722ed1";
const progressWarningColor = "#ffa500";

const pinnedCardShadow =
    "0 7px 2px #00000008, 0 4px 2px #00000017, 0 1px 1px #00000029, 0 0 1px #0000002e";

type CopyStatus = "copied" | "failed";

export const VaultCodeCard: React.FC<VaultCodeCardProps> = ({
    entry,
    layout = "grid",
    sourceIds,
    sharedCount = 0,
    timeOffset,
    onEdit,
    onDelete,
    onTogglePin,
    onAdvanceCounter,
    isAdvancing,
}) => {
    const [otp, setOtp] = useState("");
    const [nextOTP, setNextOTP] = useState("");
    const [errorMessage, setErrorMessage] = useState("");
    const [copyStatus, setCopyStatus] = useState<CopyStatus>();
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

    const isCounterBased = entry.type == "hotp";

    const regen = useCallback(() => {
        try {
            const [current, next] = generateOTPs(
                codeFromVaultEntry(entry),
                timeOffset,
            );
            setOtp(current);
            setNextOTP(next);
            setErrorMessage("");
        } catch (e) {
            setErrorMessage(e instanceof Error ? e.message : String(e));
        }
    }, [entry, timeOffset]);

    useEffect(() => {
        regen();
        if (isCounterBased) return;

        const periodMs = entry.period * 1000;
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
    }, [entry.period, isCounterBased, regen, timeOffset]);

    useEffect(() => {
        if (!copyStatus) return;
        const timeout = setTimeout(
            () => setCopyStatus(undefined),
            copyStatus == "failed" ? 3000 : 1500,
        );
        return () => clearTimeout(timeout);
    }, [copyStatus]);

    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(otp);
            setCopyStatus("copied");
        } catch (e) {
            log.error("Failed to copy vault code", e);
            setCopyStatus("failed");
        }
    };

    const closeMenu = () => setMenuAnchor(null);

    const runMenuAction = (action: () => void) => () => {
        closeMenu();
        action();
    };

    // The same numbers across all three layouts: which column width, which
    // padding, which code size. A layout changes these, never the actions.
    const metrics = codeLayouts[layout];
    const isList = layout == "list";

    // One copy control for all three layouts: the icon alone, on the shared
    // toolbar square, so it and the overflow button beside it are the same
    // width, height, radius and border. The label lives in the tooltip.
    const copyControl = <CopyButton {...{ copyStatus, copyCode }} />;

    const nextCodeLine = isCounterBased ? (
        <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
            <AppButton
                label={t("aw_vault_next_code")}
                size="row"
                startIcon={ArrowRightDoubleIcon}
                onClick={() => void onAdvanceCounter(entry)}
                busy={isAdvancing}
            />
            {!isList && (
                <Typography
                    sx={{
                        fontSize: 11.5,
                        fontWeight: 500,
                        color: "text.faint",
                    }}
                >
                    {t("aw_vault_counter_value", {
                        counter: entry.counter ?? 0,
                    })}
                </Typography>
            )}
        </Stack>
    ) : (
        <Stack direction="row" sx={{ gap: 0.75, alignItems: "baseline" }}>
            <Typography
                sx={{ fontSize: 11.5, fontWeight: 500, color: "text.faint" }}
            >
                {t("aw_vault_next_code_short")}
            </Typography>
            <Typography
                sx={{
                    fontSize: 12.5,
                    fontWeight: 500,
                    color: "text.faint",
                    fontVariantNumeric: "tabular-nums",
                }}
            >
                <span data-demo-mask>{prettyFormatCode(nextOTP)}</span>
            </Typography>
        </Stack>
    );

    const actionsMenu = (
        <Menu
            anchorEl={menuAnchor}
            open={!!menuAnchor}
            onClose={closeMenu}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
            marginThreshold={8}
            slotProps={{ paper: { sx: menuPaperSx } }}
        >
            <MenuItem
                sx={menuItemSx}
                onClick={runMenuAction(() => onEdit(entry))}
            >
                <HugeiconsIcon
                    icon={PencilEdit01Icon}
                    size={17}
                    strokeWidth={1.8}
                />
                {t("aw_vault_edit_entry")}
            </MenuItem>
            <MenuItem
                sx={menuItemSx}
                onClick={runMenuAction(() => onTogglePin(entry))}
            >
                <HugeiconsIcon icon={Pin02Icon} size={17} strokeWidth={1.8} />
                {entry.pinned ? t("aw_vault_unpin") : t("aw_vault_pin")}
            </MenuItem>
            <Divider sx={{ my: "4px !important" }} />
            <MenuItem
                sx={{ ...menuItemSx, color: "critical.main" }}
                onClick={runMenuAction(() => onDelete(entry))}
            >
                <HugeiconsIcon
                    icon={Delete02Icon}
                    size={17}
                    strokeWidth={1.8}
                />
                {t("aw_vault_delete_entry")}
            </MenuItem>
        </Menu>
    );

    const actionsButton = (
        <ActionsButton
            label={t("aw_vault_actions")}
            onClick={(e) => setMenuAnchor(e.currentTarget)}
            open={!!menuAnchor}
        />
    );

    const sourceMarks = (
        <SourceMarks
            sourceIds={sourceIds ?? [entry.sourceId]}
            sharedCount={sharedCount}
            masked={
                !!sourceIds &&
                sourceIds.length > 1 &&
                !sourceIds.includes(entry.sourceId)
            }
        />
    );

    if (errorMessage) {
        return (
            <Box sx={cardSurfaceSx(!!entry.pinned)}>
                <Typography sx={{ fontSize: 15, fontWeight: 600 }}>
                    <IssuerIcon issuer={entry.issuer} size={24} />
                    {entry.issuer}
                </Typography>
                <Typography
                    role="alert"
                    sx={{ fontSize: 12, color: "critical.main" }}
                >
                    {errorMessage}
                </Typography>
            </Box>
        );
    }

    // The compact row: issuer and account on the left, the code on the right,
    // and everything that does not fit one line inside the menu. The validity
    // bar is the row's top edge instead of a strip above it, which keeps a row
    // two lines tall.
    if (isList) {
        return (
            <Box
                data-testid="vault-card"
                data-layout="list"
                sx={cardSurfaceSx(!!entry.pinned)}
            >
                {entry.pinned && <PinnedAside />}
                <Box sx={{ position: "relative", zIndex: 1, px: 1.5 }}>
                    <Box sx={{ height: 3, width: "100%", overflow: "hidden" }}>
                        <ValidityBar entry={entry} timeOffset={timeOffset} />
                    </Box>
                </Box>
                <Stack
                    direction="row"
                    sx={{
                        alignItems: "center",
                        gap: 1,
                        px: metrics.cardX,
                        pt: metrics.cardTop,
                        pb: metrics.cardBottom,
                        minHeight: rowMinHeight,
                    }}
                >
                    <Stack sx={{ flex: 1, minWidth: 0, gap: "1px" }}>
                        <Stack
                            direction="row"
                            sx={{
                                alignItems: "center",
                                gap: 0.75,
                                minWidth: 0,
                            }}
                        >
                            <IssuerIcon
                                issuer={entry.issuer}
                                size={metrics.issuerSize}
                            />
                            <Typography
                                noWrap
                                sx={{
                                    fontSize: 14,
                                    fontWeight: 650,
                                    lineHeight: "20px",
                                    minWidth: 0,
                                    flexShrink: 1,
                                }}
                            >
                                {entry.issuer}
                            </Typography>
                            {sourceMarks}
                            {/* A row is one line per side, so it gives the tags
                                less room than a card: one tag, then the count. */}
                            {!!entry.tags?.length && (
                                <Tags tags={entry.tags} max={rowVisibleTagCount} />
                            )}
                        </Stack>
                        <Stack
                            direction="row"
                            sx={{ gap: 0.5, alignItems: "center", minWidth: 0 }}
                        >
                            <Typography
                                noWrap
                                sx={{
                                    fontSize: 12,
                                    fontWeight: 500,
                                    lineHeight: "17px",
                                    color: "text.muted",
                                    minWidth: 0,
                                }}
                            >
                                {entry.account}
                            </Typography>
                        </Stack>
                    </Stack>
                    <Stack
                        direction="row"
                        sx={{ alignItems: "center", gap: 0.75, flexShrink: 0 }}
                    >
                        <Stack sx={{ alignItems: "flex-end", gap: "1px" }}>
                            <Typography
                                sx={{
                                    whiteSpace: "nowrap",
                                    fontFamily:
                                        '"Outfit Variable", Outfit, sans-serif',
                                    fontSize: metrics.codeSize,
                                    fontWeight: 700,
                                    lineHeight: metrics.codeLineHeight,
                                    fontVariantNumeric: "tabular-nums",
                                    letterSpacing: "0.02em",
                                }}
                            >
                                <span data-demo-mask>
                                    {prettyFormatCode(otp)}
                                </span>
                            </Typography>
                            {nextCodeLine}
                        </Stack>
                        {copyControl}
                        {actionsButton}
                    </Stack>
                </Stack>
                {actionsMenu}
            </Box>
        );
    }

    return (
        <Box
            data-testid="vault-card"
            data-layout={layout}
            sx={cardSurfaceSx(!!entry.pinned)}
        >
            {entry.pinned && <PinnedRibbon />}
            <Box
                sx={{
                    position: "relative",
                    zIndex: 1,
                    height: 3,
                    width: "100%",
                }}
            >
                <ValidityBar entry={entry} timeOffset={timeOffset} />
            </Box>
            <Stack
                sx={{
                    px: metrics.cardX,
                    pt: metrics.cardTop,
                    pb: metrics.cardBottom,
                    gap: metrics.cardGap,
                }}
            >
                <Stack
                    direction="row"
                    sx={{ gap: 1, alignItems: "flex-start" }}
                >
                    <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
                        <Stack
                            direction="row"
                            sx={{
                                alignItems: "center",
                                gap: 0.75,
                                minWidth: 0,
                            }}
                        >
                            <IssuerIcon
                                issuer={entry.issuer}
                                size={metrics.issuerSize}
                            />
                            <Typography
                                noWrap
                                sx={{
                                    fontSize: layout == "large" ? 16 : 15,
                                    fontWeight: 600,
                                    lineHeight: "21px",
                                    letterSpacing: "-0.011em",
                                    // The name yields before the tags do: a long
                                    // issuer gets an ellipsis, a tag never wraps
                                    // onto a line of its own.
                                    minWidth: 0,
                                    flexShrink: 1,
                                }}
                            >
                                {entry.issuer}
                            </Typography>
                            {sourceMarks}
                            {!!entry.tags?.length && (
                                <Tags tags={entry.tags} />
                            )}
                        </Stack>
                        <Typography
                            noWrap
                            sx={{
                                fontSize: 12.5,
                                fontWeight: 500,
                                lineHeight: "18px",
                                color: "text.muted",
                            }}
                        >
                            {entry.account}
                        </Typography>
                    </Stack>
                    {actionsButton}
                </Stack>

                {/* The code, and the copy button on the same right edge as the
                    menu above it: one column, both controls, no drift between
                    the two rows. */}
                <Stack
                    direction="row"
                    sx={{
                        alignItems: "flex-end",
                        justifyContent: "space-between",
                        gap: 1,
                    }}
                >
                    <Stack sx={{ gap: 0.5, minWidth: 0 }}>
                        <Typography
                            sx={{
                                whiteSpace: "nowrap",
                                fontFamily:
                                    '"Outfit Variable", Outfit, sans-serif',
                                fontSize: metrics.codeSize,
                                fontWeight: 700,
                                lineHeight: metrics.codeLineHeight,
                                fontVariantNumeric: "tabular-nums",
                                letterSpacing: "0.02em",
                            }}
                        >
                            <span data-demo-mask>
                                {prettyFormatCode(otp)}
                            </span>
                        </Typography>
                        {nextCodeLine}
                    </Stack>
                    {copyControl}
                </Stack>
            </Stack>

            {actionsMenu}
        </Box>
    );
};

/**
 * Where the code comes from, drawn as one mark per source.
 *
 * A code held by two sources gets both marks, overlapping slightly and named in
 * the accessible label, so the card says "this is the same code in both places"
 * without a second card. One source keeps the plain mark it always had.
 */
const SourceMarks: React.FC<{
    sourceIds: string[];
    sharedCount: number;
    /** Set when only one of several copies is in the current filter. */
    masked?: boolean;
}> = ({ sourceIds, sharedCount, masked }) => {
    const marks = sourceIds.map((id) => ({
        source: id === "kv" ? ("kv" as const) : ("ente" as const),
        // The source tag follows whatever logo the user gave that source, so a
        // card can be traced back to the row it came from.
        markSrc: sourceIconSrc(getUiSettings().sourceIcons?.[id]),
    }));
    return (
        <Stack
            direction="row"
            sx={{ alignItems: "center", gap: 0.5, flexShrink: 0 }}
        >
            <Stack
                direction="row"
                aria-label={t("aw_vault_sources_label", {
                    count: marks.length,
                })}
                sx={{ "& > *:not(:first-of-type)": { ml: "-6px" } }}
            >
                {marks.map(({ source, markSrc }, index) => (
                    // The two marks overlap slightly; a ring in the card's own
                    // colour is what keeps the lower one readable instead of
                    // letting them merge into a single smudge.
                    <Box
                        key={index}
                        sx={(theme) => ({
                            display: "flex",
                            borderRadius: "6px",
                            boxShadow: `0 0 0 2px ${"#f4f4f4"}`,
                            ...theme.applyStyles("dark", {
                                boxShadow: "0 0 0 2px #212121",
                            }),
                        })}
                    >
                        <DataSourceIcon
                            source={source}
                            size="inline"
                            active={masked}
                            {...{ markSrc }}
                        />
                    </Box>
                ))}
            </Stack>
            {sharedCount > 1 && (
                <Typography
                    sx={{ fontSize: 11, fontWeight: 500, color: "text.faint" }}
                >
                    {t("aw_vault_shared_code")}
                </Typography>
            )}
        </Stack>
    );
};

interface CopyButtonProps {
    copyStatus: CopyStatus | undefined;
    copyCode: () => Promise<void>;
}

const CopyButton: React.FC<CopyButtonProps> = ({ copyStatus, copyCode }) => (
    <ToolButton
        label={t("aw_vault_copy")}
        status={
            copyStatus === "failed"
                ? t("auth_copy_code_failed")
                : copyStatus === "copied"
                  ? t("copied")
                  : undefined
        }
        icon={
            copyStatus === "failed"
                ? AlertCircleIcon
                : copyStatus === "copied"
                  ? Tick02Icon
                  : Copy01Icon
        }
        // The result is carried by the icon and the colour only; the box stays
        // 30 px so the two buttons never shift against each other mid-click.
        iconColor={
            copyStatus === "failed"
                ? "critical.main"
                : copyStatus === "copied"
                  ? progressColor
                  : undefined
        }
        onClick={() => void copyCode()}
    />
);

/**
 * The card's overflow button. Same shared square as the copy button, which is
 * what keeps the two the same size and right-aligned to the card.
 */
const ActionsButton: React.FC<{
    label: string;
    open: boolean;
    onClick: (e: React.MouseEvent<HTMLElement>) => void;
}> = ({ label, open, onClick }) => (
    <ToolButton
        label={label}
        icon={MoreHorizontalIcon}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onClick}
    />
);

const ValidityBar: React.FC<{ entry: VaultEntry; timeOffset: number }> = ({
    entry,
    timeOffset,
}) => {
    const isCounterBased = entry.type == "hotp";
    const [progress, setProgress] = useState(isCounterBased ? 1 : 0);

    useEffect(() => {
        if (isCounterBased) return;
        const periodMs = entry.period * 1000;
        const advance = () => {
            const elapsed = (Date.now() + timeOffset) % periodMs;
            setProgress((periodMs - elapsed) / periodMs);
        };
        advance();
        const ticker = setInterval(advance, 50);
        return () => clearInterval(ticker);
    }, [entry.period, timeOffset, isCounterBased]);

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

const PinnedRibbon: React.FC = () => (
    <>
        <Box
            sx={{
                position: "absolute",
                top: 0,
                right: 0,
                width: 34,
                height: 34,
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
                top: 5,
                right: 5,
                zIndex: 2,
                width: 11,
                height: 11,
                filter: "brightness(0) invert(1)",
                pointerEvents: "none",
            }}
        />
    </>
);

/**
 * The compact row's pin mark: a bar down the leading edge, since the ribbon in
 * the corner would sit on top of the code.
 */
const PinnedAside: React.FC = () => (
    <Box
        aria-hidden
        sx={{
            position: "absolute",
            top: 8,
            bottom: 8,
            left: 0,
            width: 3,
            borderRadius: "0 2px 2px 0",
            backgroundColor: progressColor,
        }}
    />
);

const cardSurfaceSx =
    (isPinned: boolean): SxProps<Theme> =>
    (theme) => ({
        position: "relative",
        display: "flex",
        flexDirection: "column",
        width: "100%",
        borderRadius: "16px",
        overflow: "hidden",
        color: "text.base",
        backgroundColor: islandControlLight,
        boxShadow: isPinned ? pinnedCardShadow : "none",
        transition: "box-shadow 150ms ease-in-out",
        ...theme.applyStyles("dark", { backgroundColor: islandControlDark }),
    });

const menuPaperSx = (theme: Theme) => ({
    mt: 0.5,
    minWidth: { xs: "min(180px, calc(100vw - 24px))", sm: 180 },
    maxWidth: "calc(100vw - 24px)",
    borderRadius: "12px",
    border: "1px solid",
    borderColor: "stroke.faint",
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.12)",
    backgroundImage: "none",
    backgroundColor: islandSurfaceLight,
    ...theme.applyStyles("dark", { backgroundColor: "#212121" }),
});

const menuItemSx = {
    gap: 1.5,
    mx: 0.5,
    px: 1.5,
    py: 1.1,
    borderRadius: "8px",
    fontSize: 13.5,
    fontWeight: 600,
};
