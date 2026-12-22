import {
    ArrowDown01Icon,
    ArrowLeft01Icon,
    ArrowRight01Icon,
    InformationCircleIcon,
    Loading03Icon,
    Search01Icon,
    Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ButtonProps } from "@mui/material";
import {
    Alert,
    Box,
    CircularProgress,
    InputBase,
    Menu,
    MenuItem,
    Paper,
    Stack,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
    type Theme,
} from "@mui/material";
import { CustomHead } from "ente-base/components/Head";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useState } from "react";
import {
    accountMenuItemSx,
    accountMenuPaperSx,
    controlDark,
    controlGap,
    controlHeight,
    controlIconSize,
    controlInnerRadius,
    controlInset,
    controlPaddingX,
    controlRadius,
    islandSurfaceLight,
    segmentWidth,
    toolbarButtonSx,
} from "../auth-layout-styles";
import { AppMenu } from "./AppMenu";
import { BrandLogo } from "./BrandLogo";
import { BrandWordmark, WordmarkVariant } from "./BrandWordmark";
import {
    appBarSx,
    fontSize,
    hiddenTagCount,
    pageColumnSx,
    pageGroundSx,
    pageMaxWidth,
    rowGap,
    rowIconSize,
    rowMinHeight,
    settingsRowHeight,
    shownTags,
    visibleTagCount,
} from "./design";

/**
 * The house style of every screen, in one file.
 *
 * One visual element, one implementation: the page frame and its title block,
 * the card, the list row, the status chip, the button, the empty state, the
 * choice menu and the toolbar controls. A screen passes data and copy; it does
 * not carry a style object of its own, and desktop and phone read the same
 * components with the responsive rules already inside them.
 */

type IconType = typeof ArrowLeft01Icon;

/**
 * What a component here accepts as extra style. The components take their base
 * style from `design.ts` and merge the caller's object on top, so a screen can
 * nudge spacing without carrying a whole style of its own. A theme callback is
 * allowed as well, for a caller whose override depends on the colour scheme.
 */
type Style =
    Record<string, unknown> | ((theme: Theme) => Record<string, unknown>);

// ---------------------------------------------------------------- page frame

interface PageShellProps extends React.PropsWithChildren {
    /** Page title, also used for the document title. */
    title: string;
    /** One line under the title: what the page is for. */
    subtitle?: string;
    /**
     * Route the back control returns to. When it is absent the app bar shows
     * the brand mark instead and the page draws its own title block, which is
     * what the home screen does.
     */
    backTo?: string;
    /** The screen's own primary action(s), in the app bar's trailing slot. */
    actions?: React.ReactNode;
    /** Drop the overflow menu (the exit screen does not need it). */
    menu?: boolean;
    /** Centre the title block, for an empty screen. */
    align?: "start" | "center";
    /**
     * Width of the content column, in px. Only the code list passes something
     * other than the default: 760 px suits a column of text, while a wall of
     * short codes reads better across a wider page. The app bar follows it, so
     * the header and the content keep one left edge.
     */
    width?: number;
}

/**
 * Ground, app bar, title block and content column.
 *
 * The app bar is the only place the signed-in app's brand appears, so the mark,
 * the wordmark and the overflow menu live here instead of in each screen. A
 * page that carries its own heading (the code list, with its action and count)
 * passes a title for the document and draws the heading in its content.
 */
export const PageShell: React.FC<PageShellProps> = ({
    title,
    subtitle,
    backTo,
    actions,
    menu = true,
    align = "start",
    width = pageMaxWidth,
    children,
}) => {
    const router = useRouter();
    const centred = align == "center";

    return (
        <Stack sx={pageGroundSx}>
            <CustomHead title={title} description={t("aw_app_description")} />
            <Stack component="header" direction="row" sx={appBarSx(width)}>
                {backTo ? (
                    <>
                        <ToolButton
                            icon={ArrowLeft01Icon}
                            label={t("go_back")}
                            onClick={() =>
                                void router.push(
                                    router.query.from === "settings"
                                        ? "/settings"
                                        : backTo,
                                )
                            }
                        />
                        <Typography
                            component="h1"
                            noWrap
                            sx={{ flex: 1, minWidth: 0, typography: "h6" }}
                        >
                            {title}
                        </Typography>
                    </>
                ) : (
                    <AppBarBrand />
                )}
                {actions}
                {menu && (
                    <AppMenu
                        onTrash={() => void router.push("/vault?panel=trash")}
                        onSettings={() => void router.push("/settings")}
                        onLogout={() => void router.push("/logout")}
                    />
                )}
            </Stack>
            <Stack
                component="main"
                sx={{
                    flex: 1,
                    ...pageColumnSx(width),
                    pb: {
                        xs: "calc(20px + env(safe-area-inset-bottom))",
                        sm: 3,
                    },
                    gap: 2,
                }}
            >
                {(subtitle || centred) && (
                    <Stack
                        sx={{
                            gap: 0.25,
                            pt: { xs: 0.5, sm: 1 },
                            pb: 0.5,
                            alignItems: centred ? "center" : "stretch",
                            textAlign: centred ? "center" : "start",
                        }}
                    >
                        <Typography
                            component="h1"
                            sx={{ m: 0, typography: "h6" }}
                        >
                            {title}
                        </Typography>
                        {subtitle && (
                            <Typography
                                component="p"
                                sx={{
                                    m: 0,
                                    maxWidth: centred ? 400 : "none",
                                    fontSize: fontSize.body,
                                    fontWeight: "regular",
                                    lineHeight: "19px",
                                    color: "text.muted",
                                    textWrap: "pretty",
                                }}
                            >
                                {subtitle}
                            </Typography>
                        )}
                    </Stack>
                )}
                {children}
            </Stack>
        </Stack>
    );
};

/**
 * The toolbar brand: the app's own O mark, then the `auth` wordmark.
 *
 * The mark and the word are one unit here, so no screen can draw half of them,
 * and the wordmark keeps its drawn shapes instead of falling back to a system
 * font. The product name is `onme` everywhere else; `auth` is only the toolbar
 * and the top left of the sign-in panel.
 */
const AppBarBrand: React.FC = () => (
    <Stack
        direction="row"
        sx={{ flex: 1, minWidth: 0, alignItems: "center", gap: 1 }}
    >
        <BrandLogo size={30} />
        <Box component="h1" sx={{ display: "flex", m: 0 }}>
            <BrandWordmark variant={WordmarkVariant.Auth} />
        </Box>
    </Stack>
);

// ---------------------------------------------------------------- controls

/**
 * One square toolbar control. The back arrow, the extension lock and anything
 * else that only shows an icon uses this, so they share a size and a press
 * state.
 */
export const ToolButton: React.FC<
    {
        icon: IconType;
        label: string;
        onClick: (e: React.MouseEvent<HTMLElement>) => void;
        /**
         * What the control says after it acted, for one that reports a result: the
         * copy button keeps one accessible name ("Copy") and puts what happened in
         * the tooltip ("Copy, copied"), so it is never renamed under a screen reader
         * mid-action.
         */
        status?: string;
        /** Paints the icon for a transient result, e.g. a copied check mark. */
        iconColor?: string;
        sx?: Style;
    } & Pick<ButtonProps, "aria-haspopup" | "aria-expanded">
> = ({ icon, label, onClick, status, iconColor, sx, ...props }) => (
    <FocusVisibleButton
        {...props}
        color="secondary"
        aria-label={label}
        title={status ? `${label}, ${status}` : label}
        aria-live={status ? "polite" : undefined}
        onClick={onClick}
        sx={(theme) => ({
            ...toolbarButtonSx(theme),
            ...(iconColor && { color: iconColor }),
            ...sx,
        })}
    >
        <HugeiconsIcon icon={icon} size={controlIconSize} strokeWidth={2} />
    </FocusVisibleButton>
);

interface SearchFieldProps {
    value: string;
    onChange: (value: string) => void;
    /** The full prompt: shown where the row is wide, and always the a11y name. */
    placeholder: string;
    /**
     * The same prompt cut to a word, for a phone. The toolbar row also holds the
     * source dropdown and the layout switch, and the long prompt was the first
     * thing to lose its tail at 390 px. Omit it and the full prompt is used at
     * every width.
     */
    placeholderShort?: string;
    /** Fills the line, as the vault's search does. */
    grow?: boolean;
    sx?: Style;
}

/**
 * The app's one search control: the vault's filter and the extension's search
 * are the same box, so the row they sit in can hold a `ToolButton` and a
 * dropdown without the three disagreeing on height or corner.
 *
 * The prompt is shortened rather than clipped: below `sm` the box shows
 * `placeholderShort` when the caller has one, which is what stops the text
 * being cut mid-word on a phone. One input carries it, so there is a single
 * text field in the tree and a single accessible name, and that name is always
 * the full prompt so a screen reader never hears the abbreviation.
 */
export const SearchField: React.FC<SearchFieldProps> = ({
    value,
    onChange,
    placeholder,
    placeholderShort,
    grow = true,
    sx,
}) => {
    const narrow = useMediaQuery(useTheme().breakpoints.down("sm"));
    return (
        <Stack
            direction="row"
            sx={(theme) => ({
                ...(grow ? { flex: 1 } : { width: { xs: "100%", sm: 488 } }),
                minWidth: 0,
                // `minHeight`, not `height`: the input is not a flex item that
                // can be measured ahead of layout, so a fixed height let it
                // collapse the box to its own line box wherever a caller drew
                // the field outside its usual row.
                minHeight: controlHeight,
                boxSizing: "border-box",
                pl: controlPaddingX,
                pr: 0.5,
                gap: controlGap,
                alignItems: "center",
                borderRadius: controlRadius,
                border: "1px solid transparent",
                transition: "border-color 150ms ease-in-out",
                backgroundColor: islandSurfaceLight,
                "&:focus-within": { borderColor: "stroke.muted" },
                ...theme.applyStyles("dark", { backgroundColor: controlDark }),
                ...sx,
            })}
        >
            <Box sx={{ display: "flex", flexShrink: 0, color: "text.muted" }}>
                <HugeiconsIcon
                    icon={Search01Icon}
                    size={controlIconSize}
                    strokeWidth={1.8}
                />
            </Box>
            <InputBase
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder={
                    narrow && placeholderShort ? placeholderShort : placeholder
                }
                fullWidth
                inputProps={{ "aria-label": placeholder }}
                sx={{ typography: "small", minWidth: 0 }}
            />
        </Stack>
    );
};

/** A spinner sized for the inside of a button. */
export const Spinner: React.FC<{ size?: number }> = ({ size = 13 }) => (
    <CircularProgress
        size={size}
        thickness={5}
        color="inherit"
        aria-hidden
        sx={{ flexShrink: 0 }}
    />
);

/**
 * The spinning icon used inside a 30 px row button, where a circular progress
 * is too heavy. Its keyframes come from `MotionKeyframes`.
 */
export const InlineSpinner: React.FC<{ size?: number }> = ({ size = 13 }) => (
    <Box
        component="span"
        aria-hidden
        className="aw-inline-spinner"
        sx={{ display: "flex", flexShrink: 0, color: "inherit" }}
    >
        <HugeiconsIcon
            icon={Loading03Icon}
            size={size}
            strokeWidth={2.2}
            style={{ animation: "aw-spin 900ms linear infinite" }}
        />
    </Box>
);

/**
 * Keyframes for the spinner and the pulsing status dot. MUI's `GlobalStyles` is
 * not mounted in this app, so they are declared once by the page frame's first
 * screen and skipped entirely under `prefers-reduced-motion`.
 */
export const MotionKeyframes: React.FC = () => (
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

// ---------------------------------------------------------------- card

interface CardProps extends React.PropsWithChildren {
    /** `plain` adds no padding: the card is a list of rows. */
    variant?: "plain" | "padded";
    sx?: Style;
}

/** The one surface every panel uses. */
export const Card: React.FC<CardProps> = ({
    variant = "padded",
    sx,
    children,
}) => (
    <Paper
        variant="outlined"
        sx={{
            p: variant == "padded" ? 2 : 0,
            borderColor: "divider",
            overflow: "hidden",
            ...sx,
        }}
    >
        {children}
    </Paper>
);

/**
 * A section heading inside a card: a title and, when the copy is long, the ⓘ
 * that holds it. Screens never draw their own.
 */
export const SectionHeader: React.FC<{
    title: string;
    description?: string;
    hint?: string;
    end?: React.ReactNode;
    sx?: Style;
}> = ({ title, description, hint, end, sx }) => (
    <Stack
        direction="row"
        sx={{ gap: 1, alignItems: "center", minWidth: 0, ...sx }}
    >
        <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
            <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                <Typography
                    component="h2"
                    sx={{
                        m: 0,
                        fontSize: fontSize.sectionTitle,
                        fontWeight: "medium",
                        lineHeight: "20px",
                    }}
                >
                    {title}
                </Typography>
                {hint && <InfoHint text={hint} />}
            </Stack>
            {description && (
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: fontSize.caption,
                        fontWeight: "regular",
                        lineHeight: "17px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {description}
                </Typography>
            )}
        </Stack>
        {end}
    </Stack>
);

// ---------------------------------------------------------------- rows

/** The hairline between two rows of one card. */
const rowDividerSx = (last: boolean | undefined) => ({
    borderBottom: last ? "none" : "1px solid",
    borderColor: "divider",
});

interface ListRowProps extends React.PropsWithChildren {
    variant?: "settings";
    /** Line one: the row's own name. */
    title: React.ReactNode;
    /** Line two: the account, the state, or one short sentence. */
    description?: React.ReactNode;
    /** Leading artwork (an icon square, a source mark). */
    leading?: React.ReactNode;
    /**
     * Trailing slot, on the title's line: the place a status chip goes. On a
     * phone it wraps under the title instead of squeezing it.
     */
    end?: React.ReactNode;
    endAfterActions?: boolean;
    /**
     * A control line, full width under the text. It is right-aligned, the same
     * edge as the trailing slot, so a column of rows reads as one edge and not
     * as two.
     */
    actions?: React.ReactNode;
    /**
     * A full-width line held to one height, drawn under the text and above the
     * controls. It is the row's facts in a fixed place: an empty one still takes
     * its height, so rows with and without details keep the same shape.
     */
    detail?: React.ReactNode;
    /** The whole row navigates: drawn as a button with a chevron. */
    onClick?: () => void;
    /**
     * The whole row is a link. Drawn as an anchor, so the browser keeps its own
     * affordances (open in a new tab, copy the address) that a button would
     * lose.
     */
    href?: string;
    /** The mark after the trailing slot, replacing the navigate chevron. */
    trailing?: React.ReactNode;
    /** An expansion, drawn under the row inside the same card. */
    children?: React.ReactNode;
    /** Marks the row as the last one, so it carries no divider. */
    last?: boolean;
    sx?: Style;
}

/** A row that is itself the control: no inner padding, no chrome of its own. */
const rowLinkSx = {
    display: "block",
    width: "100%",
    minWidth: 0,
    p: 0,
    borderRadius: 0,
    textAlign: "left",
    textDecoration: "none",
    textTransform: "none",
    color: "text.base",
    backgroundColor: "transparent",
    "&:hover": { backgroundColor: "fill.faintHover" },
    "&:active": { backgroundColor: "fill.muted" },
    "&:focus-visible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: -2,
    },
} as const;

export const ListIcon: React.FC<{ icon: IconType; color?: string }> = ({
    icon,
    color = "text.muted",
}) => (
    <Box aria-hidden sx={{ display: "flex", flexShrink: 0, color }}>
        <HugeiconsIcon icon={icon} size={rowIconSize} strokeWidth={1.8} />
    </Box>
);

/**
 * One row of a list.
 *
 * The row keeps the same minimum height whether it carries a chip, a button or
 * nothing, so a mixed list lines up, and everything it holds is data the screen
 * hands over. On a phone the trailing slot and the action line wrap under the
 * title rather than widening the page.
 */
export const ListRow: React.FC<ListRowProps> = ({
    variant,
    title,
    description,
    leading,
    end,
    endAfterActions,
    actions,
    detail,
    onClick,
    href,
    trailing,
    last,
    sx,
    children,
}) => {
    const settings = variant === "settings";
    const body = (
        <Stack
            direction="row"
            sx={{
                flexWrap: settings ? "nowrap" : { xs: "wrap", sm: "nowrap" },
                alignItems: "center",
                columnGap: rowGap,
                rowGap: 0.5,
                minWidth: 0,
                width: "100%",
            }}
        >
            {leading}
            <Stack sx={{ flex: 1, minWidth: 0, gap: "1px" }}>
                <Typography
                    noWrap
                    sx={{
                        fontSize: fontSize.rowTitle,
                        fontWeight: "medium",
                        lineHeight: "20px",
                    }}
                >
                    {title}
                </Typography>
                {description && (
                    <Typography
                        noWrap
                        sx={{
                            fontSize: fontSize.caption,
                            fontWeight: "regular",
                            lineHeight: "17px",
                            color: "text.muted",
                        }}
                    >
                        {description}
                    </Typography>
                )}
            </Stack>
            {end && (
                <Box
                    sx={{
                        order: { sm: endAfterActions ? 1 : 0 },
                        ml: "auto",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                    }}
                >
                    {end}
                </Box>
            )}
            {actions && (
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: 0.5,
                        flexShrink: 0,
                        flexBasis: { xs: "100%", sm: "auto" },
                        flexWrap: "wrap",
                    }}
                >
                    {actions}
                </Box>
            )}
            {trailing && (
                <Box
                    sx={{
                        display: "flex",
                        flexShrink: 0,
                        alignItems: "center",
                        color: "text.faint",
                    }}
                >
                    {trailing}
                </Box>
            )}
            {onClick && !trailing && (
                <ListIcon
                    icon={ArrowRight01Icon}
                    color={settings ? "text.faint" : undefined}
                />
            )}
        </Stack>
    );

    const inner = (
        <Stack
            sx={{
                pl: 2,
                pr: 1.5,
                py: settings ? 0 : "14px",
                minHeight: settings ? settingsRowHeight : rowMinHeight,
                justifyContent: "center",
                gap: 1,
            }}
        >
            {body}
            {detail}
            {children}
        </Stack>
    );

    return (
        <Box sx={{ ...rowDividerSx(last || settings), ...sx }}>
            {onClick || href ? (
                href ? (
                    <Box
                        component="a"
                        href={href}
                        target="_blank"
                        rel="noreferrer noopener"
                        sx={rowLinkSx}
                    >
                        {inner}
                    </Box>
                ) : (
                    <FocusVisibleButton
                        color="secondary"
                        onClick={onClick}
                        aria-label={
                            typeof title == "string" ? title : undefined
                        }
                        sx={(theme) => ({
                            ...rowLinkSx,
                            ...(settings && {
                                position: "relative",
                                ...(!last && {
                                    "&::after": {
                                        content: '""',
                                        position: "absolute",
                                        bottom: 0,
                                        left: 16,
                                        right: 12,
                                        borderBottom: "1px solid",
                                        borderColor: "divider",
                                    },
                                }),
                                "&:hover": { bgcolor: "rgba(0, 0, 0, 0.03)" },
                                "&:active": { bgcolor: "rgba(0, 0, 0, 0.06)" },
                                ...theme.applyStyles("dark", {
                                    "&:hover": {
                                        bgcolor: "rgba(255, 255, 255, 0.03)",
                                    },
                                    "&:active": {
                                        bgcolor: "rgba(255, 255, 255, 0.06)",
                                    },
                                }),
                            }),
                            "&.Mui-focusVisible": {
                                outline: "2px solid",
                                outlineColor: "accent.main",
                                outlineOffset: -2,
                            },
                        })}
                    >
                        {inner}
                    </FocusVisibleButton>
                )
            ) : (
                inner
            )}
        </Box>
    );
};

// ---------------------------------------------------------------- chips

export type ChipTone =
    "neutral" | "success" | "warning" | "critical" | "accent";

const chipTones: Record<
    ChipTone,
    { light: { fg: string; bg: string }; dark: { fg: string; bg: string } }
> = {
    neutral: {
        light: { fg: "#575757", bg: "rgba(0, 0, 0, 0.055)" },
        dark: { fg: "#c9c9c9", bg: "rgba(255, 255, 255, 0.09)" },
    },
    success: {
        light: { fg: "#027a48", bg: "rgba(18, 183, 106, 0.12)" },
        dark: { fg: "#4ade80", bg: "rgba(74, 222, 128, 0.14)" },
    },
    warning: {
        light: { fg: "#b54708", bg: "rgba(247, 144, 9, 0.14)" },
        dark: { fg: "#fbbf24", bg: "rgba(251, 191, 36, 0.16)" },
    },
    critical: {
        light: { fg: "#b42318", bg: "rgba(220, 38, 38, 0.10)" },
        dark: { fg: "#f87171", bg: "rgba(248, 113, 113, 0.16)" },
    },
    accent: {
        light: { fg: "#9610d6", bg: "rgba(150, 16, 214, 0.09)" },
        dark: { fg: "#c76cff", bg: "rgba(199, 108, 255, 0.16)" },
    },
};

/**
 * A bubble: a dot (or a mark), a short label, and the numbers that belong to
 * it. Status is never bare text — the bubble carries the colour, so a row can
 * be scanned without reading it.
 */
export const Chip: React.FC<{
    tone?: ChipTone;
    label: string;
    /** A leading dot, which pulses while the state is in progress. */
    dot?: boolean;
    pulse?: boolean;
    /** A leading icon instead of the dot. */
    icon?: IconType;
    title?: string;
}> = ({ tone = "neutral", label, dot, pulse, icon, title }) => {
    const colors = chipTones[tone];
    return (
        <Stack
            component="span"
            direction="row"
            title={title}
            aria-live="polite"
            sx={(theme) => ({
                display: "inline-flex",
                alignItems: "center",
                gap: 0.5,
                flexShrink: 0,
                maxWidth: "100%",
                px: 0.9,
                height: 22,
                borderRadius: "999px",
                color: colors.light.fg,
                backgroundColor: colors.light.bg,
                ...theme.applyStyles("dark", {
                    color: colors.dark.fg,
                    backgroundColor: colors.dark.bg,
                }),
            })}
        >
            {dot && (
                <Box
                    component="span"
                    aria-hidden
                    sx={{
                        width: 6,
                        height: 6,
                        flexShrink: 0,
                        borderRadius: "50%",
                        backgroundColor: "currentColor",
                        ...(pulse && {
                            animation: "aw-pulse 1.2s ease-in-out infinite",
                        }),
                    }}
                />
            )}
            {icon && (
                <HugeiconsIcon
                    icon={icon}
                    size={12}
                    strokeWidth={2.2}
                    style={{ flexShrink: 0 }}
                />
            )}
            <Typography
                component="span"
                noWrap
                sx={{
                    fontSize: fontSize.micro,
                    fontWeight: "medium",
                    lineHeight: "15px",
                    color: "inherit",
                }}
            >
                {label}
            </Typography>
        </Stack>
    );
};

/**
 * A code's tags, as they appear on the card's title row.
 *
 * The row shares its width with the issuer name, the source marks and the two
 * icon buttons, so the tags may not take a line of their own and may not push
 * anything off the card: it draws `shownTags` and counts the rest. The
 * full list stays in the row's own description, and in the editor, which is
 * where tags are actually changed.
 */
export const Tags: React.FC<{ tags: string[]; max?: number }> = ({
    tags,
    max = visibleTagCount,
}) => {
    const shown = shownTags(tags, max);
    const hidden = hiddenTagCount(tags, max);
    return (
        <Stack
            component="span"
            direction="row"
            title={tags.join(" ")}
            sx={{
                gap: 0.5,
                alignItems: "center",
                minWidth: 0,
                overflow: "hidden",
            }}
        >
            {shown.map((tag) => (
                <Chip key={tag} tone="neutral" label={tag} />
            ))}
            {hidden > 0 && (
                <Typography
                    component="span"
                    sx={{
                        flexShrink: 0,
                        fontSize: fontSize.micro,
                        fontWeight: "medium",
                        lineHeight: "15px",
                        color: "text.faint",
                        whiteSpace: "nowrap",
                    }}
                >
                    {`+${hidden}`}
                </Typography>
            )}
        </Stack>
    );
};

// ---------------------------------------------------------------- buttons

export type ButtonTone = "primary" | "secondary" | "danger";

/**
 * How tall a button is, and what that costs in padding.
 *
 * `page` is a screen's own action, at the 44 px that reads as a call rather
 * than a control. `bar` is `controlHeight`: the same button when it lines up
 * with the search field, the source dropdown and the overflow menu. `row` is a
 * button inside a list row, where the row already sets the rhythm.
 */
export type ButtonSize = "page" | "bar" | "row";

const buttonSizeSx = {
    page: { minHeight: 44, px: 2, py: 1.5, iconSize: 20 },
    bar: {
        minHeight: controlHeight,
        px: controlPaddingX,
        py: 0,
        iconSize: controlIconSize,
    },
    row: { minHeight: 32, px: 1.25, py: 0.75, iconSize: 16 },
} as const;

/** Shared sizing for actions that render as a button, anchor or file label. */
export const buttonSx =
    (tone: ButtonTone = "secondary", size: ButtonSize = "page") =>
    (theme: Theme) => ({
        ...theme.typography[size === "row" ? "small" : "body"],
        minWidth: 0,
        minHeight: buttonSizeSx[size].minHeight,
        maxWidth: "100%",
        px: buttonSizeSx[size].px,
        py: buttonSizeSx[size].py,
        gap: 0.5,
        borderRadius: size === "bar" ? controlRadius : "4px",
        fontWeight: "medium",
        textTransform: "none" as const,
        whiteSpace: "nowrap" as const,
        color:
            tone === "danger"
                ? "critical.main"
                : tone === "primary"
                  ? "accent.contrastText"
                  : "text.base",
        bgcolor:
            tone === "primary"
                ? "accent.main"
                : tone === "secondary"
                  ? "secondary.main"
                  : "transparent",
        "&:hover": {
            bgcolor:
                tone === "primary"
                    ? "accent.dark"
                    : tone === "secondary"
                      ? "secondary.dark"
                      : "action.hover",
        },
        "&:active": { filter: "brightness(0.94)" },
        "&.Mui-disabled": {
            color: "text.disabled",
            bgcolor: "action.disabledBackground",
        },
    });

interface AppButtonProps extends Omit<
    ButtonProps,
    "color" | "size" | "startIcon" | "endIcon" | "sx"
> {
    label: string;
    tone?: ButtonTone;
    size?: ButtonSize;
    startIcon?: IconType;
    endIcon?: IconType;
    leading?: React.ReactNode;
    busy?: boolean;
    iconOnly?: boolean;
    sx?: Style;
}

export const AppButton: React.FC<AppButtonProps> = ({
    label,
    tone = "secondary",
    size = "page",
    startIcon,
    endIcon,
    leading,
    busy,
    disabled,
    iconOnly,
    title,
    sx,
    ...props
}) => {
    const style = buttonSx(tone, size);
    const iconSize = buttonSizeSx[size].iconSize;
    // The override is merged here rather than spread into the style object:
    // spreading a theme callback would serialise the function itself, so a
    // caller that needs the colour scheme would silently lose every property.
    const override = typeof sx == "function" ? sx : () => sx;
    return (
        <FocusVisibleButton
            {...props}
            color="secondary"
            disabled={disabled || busy}
            aria-busy={busy}
            aria-label={props["aria-label"] ?? title ?? label}
            title={title ?? label}
            sx={(theme) => ({
                ...style(theme),
                position: "relative",
                ...(iconOnly && { width: buttonSizeSx[size].minHeight, px: 0 }),
                ...override(theme),
            })}
        >
            <Box
                component="span"
                sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 0.5,
                    maxWidth: "100%",
                    opacity: busy && iconOnly ? 0 : 1,
                }}
            >
                {leading}
                {startIcon && (
                    <HugeiconsIcon
                        icon={startIcon}
                        size={iconSize}
                        strokeWidth={2}
                    />
                )}
                {!iconOnly && (
                    <Box
                        component="span"
                        sx={{ overflow: "hidden", textOverflow: "ellipsis" }}
                    >
                        {label}
                    </Box>
                )}
                {endIcon && (
                    <HugeiconsIcon
                        icon={endIcon}
                        size={iconSize}
                        strokeWidth={2}
                    />
                )}
            </Box>
            {busy !== undefined && (
                <Box
                    component="span"
                    sx={{
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                        width: iconSize,
                        height: iconSize,
                        ...(iconOnly
                            ? { position: "absolute", inset: 0, m: "auto" }
                            : {}),
                    }}
                >
                    {busy && <InlineSpinner size={iconSize} />}
                </Box>
            )}
        </FocusVisibleButton>
    );
};

// ---------------------------------------------------------------- segcontrol

export interface SegmentOption<T extends string> {
    value: T;
    /** The text shown on the segment, or its tooltip when it is icon-only. */
    label: string;
    icon?: IconType;
}

interface SegmentedControlProps<T extends string> {
    /** The group's name, for the accessible role. */
    label: string;
    options: readonly SegmentOption<T>[];
    value: T;
    onChange: (value: T) => void;
    /**
     * Icon-only segments: the label moves to `title` and `aria-label`, and the
     * group stays narrow enough for a phone's toolbar. Off by default, so the
     * segments carry their text where there is room for it.
     */
    iconsOnly?: boolean;
    sx?: Style;
}

/**
 * A row of segments where exactly one is on: the app's one segmented control.
 * It is the same control whether it sits in a form (a code's type, a source's
 * storing mode) or in the code list's toolbar (two layouts) — the caller
 * passes the options and the current value, the selected segment is drawn on a
 * raised surface, and keyboard focus gets the accent outline.
 */
export const SegmentedControl = <T extends string>({
    label,
    options,
    value,
    onChange,
    iconsOnly,
    sx,
}: SegmentedControlProps<T>) => (
    <Stack
        direction="row"
        role="radiogroup"
        aria-label={label}
        sx={{
            flexShrink: 0,
            gap: 0.5,
            p: `${controlInset}px`,
            borderRadius: controlRadius,
            bgcolor: "fill.faint",
            ...sx,
        }}
    >
        {options.map((option) => {
            const selected = option.value == value;
            return (
                <Box
                    component="button"
                    type="button"
                    key={option.value}
                    role="radio"
                    aria-checked={selected}
                    aria-label={iconsOnly ? option.label : undefined}
                    title={iconsOnly ? option.label : undefined}
                    onClick={() => onChange(option.value)}
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 0.5,
                        flex: iconsOnly ? "0 0 auto" : 1,
                        width: iconsOnly ? segmentWidth : "auto",
                        minWidth: 0,
                        height: controlHeight - controlInset * 2,
                        px: iconsOnly ? 0 : 1,
                        border: "none",
                        borderRadius: controlInnerRadius,
                        font: "inherit",
                        fontSize: fontSize.caption,
                        fontWeight: "medium",
                        whiteSpace: "nowrap",
                        cursor: "pointer",
                        color: selected ? "text.base" : "text.muted",
                        bgcolor: selected ? "background.paper" : "transparent",
                        "&:hover": {
                            bgcolor: selected
                                ? "background.paper"
                                : "action.hover",
                        },
                        "&:focus-visible": {
                            outline: "2px solid",
                            outlineColor: "accent.main",
                            outlineOffset: 1,
                        },
                    }}
                >
                    {option.icon && (
                        <HugeiconsIcon
                            icon={option.icon}
                            size={15}
                            strokeWidth={selected ? 2.2 : 1.9}
                        />
                    )}
                    {!iconsOnly && <Box component="span">{option.label}</Box>}
                </Box>
            );
        })}
    </Stack>
);

// ---------------------------------------------------------------- states

/** A screen with nothing to show yet, or nothing to show at all. One icon, one
 * sentence, at most one action. */
export const EmptyState: React.FC<{
    icon: IconType;
    title: string;
    body?: string;
    action?: React.ReactNode;
    /** While loading, the icon pulses and the title is the only line. */
    busy?: boolean;
    /** One line tall, for a card that is merely empty rather than a screen. */
    compact?: boolean;
}> = ({ icon, title, body, action, busy, compact }) => (
    <Stack
        role={busy ? "status" : undefined}
        sx={{
            alignItems: "center",
            textAlign: "center",
            gap: compact ? 0.75 : 1.25,
            px: 2,
            py: compact ? 1.5 : { xs: 4, sm: 6 },
        }}
    >
        <Box
            aria-hidden
            sx={(theme) => ({
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: compact ? 28 : 46,
                height: compact ? 28 : 46,
                borderRadius: compact ? "9px" : "14px",
                color: "accent.main",
                backgroundColor: "rgba(150, 16, 214, 0.09)",
                ...(busy && {
                    animation: "aw-pulse 1.4s ease-in-out infinite",
                }),
                ...theme.applyStyles("dark", {
                    color: "#c76cff",
                    backgroundColor: "rgba(199, 108, 255, 0.16)",
                }),
            })}
        >
            <HugeiconsIcon
                icon={icon}
                size={compact ? 15 : 23}
                strokeWidth={1.7}
            />
        </Box>
        <Stack sx={{ gap: 0.5, maxWidth: 380, alignItems: "center" }}>
            <Typography
                component="p"
                sx={{
                    m: 0,
                    fontSize: fontSize.sectionTitle,
                    fontWeight: "medium",
                    lineHeight: "20px",
                }}
            >
                {title}
            </Typography>
            {body && (
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: fontSize.body,
                        fontWeight: "regular",
                        lineHeight: "19px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {body}
                </Typography>
            )}
        </Stack>
        {action}
    </Stack>
);

/** A problem banner shown above a form, with `role="alert"` for assistive
 * tech. */
export const Notice: React.FC<React.PropsWithChildren> = ({ children }) => (
    <Alert severity="error" role="alert">
        {children}
    </Alert>
);

// ---------------------------------------------------------------- hints

/**
 * Explanatory copy that does not deserve permanent screen space. Rendered as a
 * focusable button so keyboard users can reach the tooltip too.
 */
export const InfoHint: React.FC<{ text: string }> = ({ text }) => (
    <Tooltip title={text} arrow placement="top" enterTouchDelay={0}>
        <Box
            component="button"
            type="button"
            aria-label={text}
            sx={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                p: 0,
                m: 0,
                border: 0,
                borderRadius: "50%",
                backgroundColor: "transparent",
                color: "text.faint",
                cursor: "pointer",
                "&:hover": { color: "text.muted" },
                "&:focus-visible": {
                    outline: "2px solid",
                    outlineColor: "accent.main",
                    outlineOffset: 1,
                },
            }}
        >
            <HugeiconsIcon
                icon={InformationCircleIcon}
                size={15}
                strokeWidth={1.8}
            />
        </Box>
    </Tooltip>
);

/**
 * Always-visible explanation shown directly under a disabled control. A
 * disabled button alone is not an answer, so every disabled affordance is
 * paired with one of these.
 */
export const DisabledNote: React.FC<{ reason: string }> = ({ reason }) => (
    <Stack
        direction="row"
        sx={{ gap: 0.5, alignItems: "flex-start", minWidth: 0 }}
    >
        <Box
            component="span"
            aria-hidden
            sx={{
                display: "flex",
                mt: "1px",
                color: "text.faint",
                flexShrink: 0,
            }}
        >
            <HugeiconsIcon
                icon={InformationCircleIcon}
                size={13}
                strokeWidth={1.8}
            />
        </Box>
        <Typography
            component="p"
            sx={{
                m: 0,
                fontSize: fontSize.micro,
                fontWeight: "regular",
                lineHeight: "16px",
                color: "text.faint",
                textWrap: "pretty",
            }}
        >
            {reason}
        </Typography>
    </Stack>
);

// ---------------------------------------------------------------- menu

export interface ChoiceMenuItem {
    label: string;
    /** The second line in the popup: what choosing this entry means. */
    description?: string;
    selected?: boolean;
    danger?: boolean;
    onSelect?: () => void;
}

interface ChoiceMenuProps {
    /** The trigger's text. It says the current choice, not "change". */
    label: string;
    items: readonly ChoiceMenuItem[];
    disabled?: boolean;
    /** Draws the trigger; the caller supplies it so the menu owns only the
     * popup. */
    children: (props: {
        open: (anchor: HTMLElement) => void;
    }) => React.ReactNode;
}

/**
 * A dropdown that opens downwards with the tick on the right — the app's one
 * choice menu (the storing mode of a source, a scope). The caller draws the
 * trigger with the shared button style, so the trigger lines up with the
 * actions beside it.
 */
export const ChoiceMenu: React.FC<ChoiceMenuProps> = ({
    items,
    disabled,
    children,
}) => {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const close = () => setAnchorEl(null);

    return (
        <>
            {children({ open: (anchor) => setAnchorEl(anchor) })}
            <Menu
                anchorEl={anchorEl}
                open={!!anchorEl && !disabled}
                onClose={close}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                marginThreshold={8}
                slotProps={{
                    paper: {
                        sx: [
                            accountMenuPaperSx,
                            {
                                minWidth: {
                                    xs: "min(260px, calc(100vw - 24px))",
                                    sm: 240,
                                },
                            },
                        ],
                    },
                }}
            >
                {items.map((item) => (
                    <MenuItem
                        key={item.label}
                        selected={item.selected}
                        onClick={() => {
                            close();
                            item.onSelect?.();
                        }}
                        sx={{
                            ...accountMenuItemSx,
                            justifyContent: "space-between",
                        }}
                    >
                        <Stack sx={{ flex: 1, minWidth: 0 }}>
                            <Typography
                                sx={{
                                    fontSize: fontSize.body,
                                    fontWeight: "medium",
                                    color: item.danger
                                        ? "critical.main"
                                        : "text.base",
                                }}
                            >
                                {item.label}
                            </Typography>
                            {item.description && (
                                <Typography
                                    sx={{
                                        fontSize: fontSize.micro,
                                        fontWeight: "regular",
                                        lineHeight: "16px",
                                        color: "text.muted",
                                        whiteSpace: "normal",
                                    }}
                                >
                                    {item.description}
                                </Typography>
                            )}
                        </Stack>
                        <Box
                            aria-hidden
                            sx={{
                                display: "flex",
                                width: 16,
                                flexShrink: 0,
                                justifyContent: "flex-end",
                                color: "accent.main",
                            }}
                        >
                            {item.selected && (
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

/** The chevron a dropdown trigger shows, drawn the same everywhere. */
export const DownChevron: React.FC = () => (
    <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2.2} />
);
