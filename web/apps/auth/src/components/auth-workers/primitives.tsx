import {
    ArrowRight01Icon,
    InformationCircleIcon,
    Logout03Icon,
    MoreVerticalIcon,
    Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    Divider,
    IconButton,
    Menu,
    MenuItem,
    Stack,
    Tooltip,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useState } from "react";

/**
 * Heading for one settings section: a mark, the name, and the ⓘ that holds the
 * explanation too long to sit under the control.
 */
export const SettingsSectionTitle: React.FC<{
    icon: typeof InformationCircleIcon;
    title: string;
    hint?: string;
}> = ({ icon, title, hint }) => (
    <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
        <Box
            aria-hidden
            sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 28,
                height: 28,
                flexShrink: 0,
                borderRadius: "8px",
                color: "accent.main",
                backgroundColor: "rgba(150, 16, 214, 0.09)",
            }}
        >
            <HugeiconsIcon icon={icon} size={16} strokeWidth={1.8} />
        </Box>
        <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>
            {title}
        </Typography>
        {hint && <InfoHint text={hint} />}
    </Stack>
);

/**
 * Explanatory copy that does not deserve permanent screen space. Rendered as a
 * focusable icon button so keyboard users can reach the tooltip too.
 */
export const InfoHint: React.FC<{ text: string }> = ({ text }) => (
    <Tooltip title={text} arrow placement="top" enterTouchDelay={0}>
        <IconButton
            size="small"
            aria-label={text}
            sx={{
                p: 0.25,
                flexShrink: 0,
                color: "text.faint",
                "&:hover": { color: "text.muted" },
            }}
        >
            <HugeiconsIcon
                icon={InformationCircleIcon}
                size={16}
                strokeWidth={1.8}
            />
        </IconButton>
    </Tooltip>
);

interface AuthWorkersCardProps extends React.PropsWithChildren {
    /** Extra style on the card surface; the surface itself is not configurable. */
    sx?: Record<string, unknown>;
}

/** Surface used by the settings-style screens, matching the code cards. */
export const AuthWorkersCard: React.FC<AuthWorkersCardProps> = ({
    children,
    sx,
}) => (
    <Box
        sx={(theme) => ({
            p: 2,
            borderRadius: "16px",
            border: "1px solid",
            borderColor: "stroke.faint",
            backgroundColor: "#fff",
            ...theme.applyStyles("dark", { backgroundColor: "#212121" }),
            ...sx,
        })}
    >
        {children}
    </Box>
);

interface DisabledNoteProps {
    reason: string;
}

/**
 * Always-visible explanation shown directly under a disabled control. A
 * disabled button alone is not an answer, so every disabled affordance in this
 * app is paired with one of these.
 */
export const DisabledNote: React.FC<DisabledNoteProps> = ({ reason }) => (
    <Stack direction="row" sx={{ gap: 0.5, alignItems: "flex-start" }}>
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
                size={14}
                strokeWidth={1.8}
            />
        </Box>
        <Typography
            component="p"
            sx={{
                m: 0,
                fontSize: 12,
                fontWeight: 500,
                lineHeight: "18px",
                color: "text.faint",
                textWrap: "pretty",
            }}
        >
            {reason}
        </Typography>
    </Stack>
);

interface SectionHeaderProps {
    title: string;
    description?: string;
    hint?: string;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
    title,
    description,
    hint,
}) => (
    <Stack sx={{ gap: 0.5 }}>
        <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
            <Typography
                component="h2"
                sx={{ fontSize: 15, fontWeight: 700, lineHeight: "22px" }}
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
                    fontSize: 13,
                    fontWeight: 500,
                    lineHeight: "20px",
                    color: "text.muted",
                    textWrap: "pretty",
                }}
            >
                {description}
            </Typography>
        )}
    </Stack>
);

/**
 * One row of a settings list. `end` holds the trailing control (a status, a
 * button); the row keeps its height and alignment so a mix of enabled and
 * disabled rows still lines up. With `onClick` the whole row is the button,
 * `icon` sits to the left of the title and description, and `arrow` marks it as
 * a destination.
 */
interface SettingsRowProps extends React.PropsWithChildren {
    title: string;
    description?: string;
    end?: React.ReactNode;
    icon?: typeof InformationCircleIcon;
    onClick?: () => void;
    arrow?: boolean;
}

export const SettingsRow: React.FC<SettingsRowProps> = ({
    title,
    description,
    end,
    icon,
    onClick,
    arrow,
    children,
}) => {
    const leading = icon && (
        <Box
            aria-hidden
            sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                color: "text.muted",
            }}
        >
            <HugeiconsIcon icon={icon} size={20} strokeWidth={1.8} />
        </Box>
    );

    const text = (
        <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
            <Typography
                sx={{ fontSize: 14.5, fontWeight: 600, lineHeight: "20px" }}
            >
                {title}
            </Typography>
            {description && (
                <Typography
                    sx={{
                        fontSize: 12.5,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {description}
                </Typography>
            )}
        </Stack>
    );

    const trailing = arrow && (
        <Box
            aria-hidden
            sx={{
                display: "flex",
                alignItems: "center",
                flexShrink: 0,
                color: "text.faint",
            }}
        >
            <HugeiconsIcon
                icon={ArrowRight01Icon}
                size={16}
                strokeWidth={2}
            />
        </Box>
    );

    if (onClick)
        return (
            <FocusVisibleButton
                color="secondary"
                onClick={onClick}
                aria-label={title}
                sx={(theme) => ({
                    minWidth: 0,
                    width: "100%",
                    minHeight: 60,
                    justifyContent: "flex-start",
                    alignItems: "center",
                    gap: 1.5,
                    px: 2,
                    py: 1.25,
                    borderRadius: 0,
                    textAlign: "left",
                    textTransform: "none",
                    fontSize: 14,
                    fontWeight: 600,
                    color: "text.base",
                    backgroundColor: "transparent",
                    "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.03)" },
                    "&:active": { backgroundColor: "rgba(0, 0, 0, 0.06)" },
                    "&.Mui-focusVisible": {
                        outline: "2px solid",
                        outlineColor: "accent.main",
                        outlineOffset: -2,
                    },
                    ...theme.applyStyles("dark", {
                        color: "text.base",
                        "&:hover": {
                            backgroundColor: "rgba(255, 255, 255, 0.05)",
                        },
                        "&:active": {
                            backgroundColor: "rgba(255, 255, 255, 0.09)",
                        },
                    }),
                })}
            >
                {leading}
                {text}
                {end}
                {trailing}
            </FocusVisibleButton>
        );

    return (
        <Stack sx={{ gap: 1 }}>
            <Stack
                direction="row"
                sx={{ gap: 1.5, alignItems: "center", flexWrap: "wrap" }}
            >
                {leading}
                {text}
                {end}
                {trailing}
            </Stack>
            {children}
        </Stack>
    );
};

const toolbarButtonSx = (theme: Theme) => ({
    minWidth: 0,
    width: 36,
    height: 36,
    p: 0,
    flexShrink: 0,
    borderRadius: "10px",
    color: "text.base",
    backgroundColor: "#fff",
    "&:hover": { backgroundColor: "#ececec" },
    ...theme.applyStyles("dark", {
        backgroundColor: "#212121",
        "&:hover": { backgroundColor: "#2b2b2b" },
    }),
});

const menuItemSx = {
    gap: 1.5,
    mx: 0.5,
    px: 1.5,
    py: 1.25,
    borderRadius: "8px",
    fontSize: 14,
    fontWeight: 600,
};

interface AppMenuProps {
    /** Opens the settings screen, which holds every other entry. */
    onSettings: () => void;
    onLogout: () => void;
    /**
     * Entries for the screen it is drawn on (its sections). They sit above the
     * general ones and are separated, so a screen-specific action never looks
     * like an app-wide destination.
     */
    extra?: {
        label: string;
        icon: typeof InformationCircleIcon;
        onSelect: () => void;
    }[];
}

/**
 * The signed-in app's one overflow menu, in the header of every screen.
 *
 * Roye 09:13 asked for the opposite of what this menu had grown into: keep it to
 * the fewest possible entries and move the rest into settings. It now carries
 * exactly two — settings and sign-out. Data sources, export and backup, about,
 * the guide, and the vault page's own sections (its list, trash and sync) are one
 * tap away, in settings, in one flat list with no nesting.
 *
 * Sign-out stays here, separated, because it is an action and not a destination:
 * a settings page with a "sign out" row would be a page you open to leave.
 *
 * A screen used to be able to add its own entries with `extra`; that is what let
 * the vault page keep a second copy of the settings list (codes, trash, sync),
 * which is the nesting this change removes. Those sections are now rows in
 * settings, so the prop is gone and nothing carries a destination any more.
 */
export const AppMenu: React.FC<AppMenuProps> = ({ onSettings, onLogout }) => {
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

    const close = () => setAnchorEl(null);

    const run = (action: () => void) => () => {
        close();
        action();
    };

    return (
        <>
            <FocusVisibleButton
                color="secondary"
                aria-label={t("aw_more_menu")}
                title={t("aw_more_menu")}
                aria-haspopup="menu"
                aria-expanded={!!anchorEl}
                onClick={(e) => setAnchorEl(e.currentTarget)}
                sx={toolbarButtonSx}
            >
                <HugeiconsIcon
                    icon={MoreVerticalIcon}
                    size={18}
                    strokeWidth={2.2}
                />
            </FocusVisibleButton>
            <Menu
                anchorEl={anchorEl}
                open={!!anchorEl}
                onClose={close}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                marginThreshold={8}
                slotProps={{
                    paper: {
                        sx: (theme) => ({
                            mt: 1,
                            minWidth: {
                                xs: "min(208px, calc(100vw - 24px))",
                                sm: 208,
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
                    list: { sx: { py: 0.5 } },
                }}
            >
                <MenuItem onClick={run(onSettings)} sx={menuItemSx}>
                    <HugeiconsIcon
                        icon={Settings01Icon}
                        size={18}
                        strokeWidth={1.8}
                    />
                    {t("settings")}
                </MenuItem>
                <Divider sx={{ my: "4px !important" }} />
                <MenuItem
                    onClick={run(onLogout)}
                    sx={{ ...menuItemSx, color: "critical.main" }}
                >
                    <HugeiconsIcon
                        icon={Logout03Icon}
                        size={18}
                        strokeWidth={1.8}
                    />
                    {t("logout")}
                </MenuItem>
            </Menu>
        </>
    );
};

interface NoticeProps {
    children: React.ReactNode;
}

/** Problem banner shown above a form, with `role="alert"` for assistive tech. */
export const Notice: React.FC<NoticeProps> = ({ children }) => (
    <Box
        role="alert"
        sx={(theme) => ({
            px: 1.5,
            py: 1,
            borderRadius: "10px",
            fontSize: 13,
            fontWeight: 500,
            lineHeight: "20px",
            color: "critical.main",
            backgroundColor: "rgba(220, 38, 38, 0.08)",
            ...theme.applyStyles("dark", {
                backgroundColor: "rgba(248, 113, 113, 0.14)",
            }),
        })}
    >
        {children}
    </Box>
);
