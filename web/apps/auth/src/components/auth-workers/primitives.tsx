import {
    DatabaseIcon,
    FileDownloadIcon,
    InformationCircleIcon,
    LockKeyholeIcon,
    Logout03Icon,
    MoreVerticalIcon,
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
 * disabled rows still lines up.
 */
interface SettingsRowProps extends React.PropsWithChildren {
    title: string;
    description?: string;
    end?: React.ReactNode;
}

export const SettingsRow: React.FC<SettingsRowProps> = ({
    title,
    description,
    end,
    children,
}) => (
    <Stack sx={{ gap: 1 }}>
        <Stack
            direction="row"
            sx={{ gap: 1.5, alignItems: "center", flexWrap: "wrap" }}
        >
            <Stack sx={{ flex: 1, minWidth: 160, gap: 0.25 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
                    {title}
                </Typography>
                {description && (
                    <Typography
                        sx={{
                            fontSize: 12,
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
            {end}
        </Stack>
        {children}
    </Stack>
);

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
    onDataSources: () => void;
    onExport: () => void;
    onAbout: () => void;
    onLogout: () => void;
    /** Extra entries for the screen it is drawn on (trash, sync). */
    extra?: {
        label: string;
        icon: typeof InformationCircleIcon;
        onSelect: () => void;
    }[];
    /** Present only when the vault is open and can be locked by hand. */
    onLock?: () => void;
}

/**
 * The signed-in app's one overflow menu, in the header of every screen.
 *
 * The flattening Roye asked for: the destinations are here directly — data
 * sources, export and backup, about, sign out — with no settings hub in between
 * and no second "logout" one level down. The menu replaces the old
 * settings-then-logout pair, which made the user open a page to reach an entry
 * that was already a menu item.
 *
 * A screen that has its own sections passes them as `extra` instead of drawing a
 * second row of buttons next to this one.
 */
export const AppMenu: React.FC<AppMenuProps> = ({
    onDataSources,
    onExport,
    onAbout,
    onLogout,
    extra,
    onLock,
}) => {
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
                {extra?.map((entry) => (
                    <MenuItem
                        key={entry.label}
                        onClick={run(entry.onSelect)}
                        sx={menuItemSx}
                    >
                        <HugeiconsIcon
                            icon={entry.icon}
                            size={18}
                            strokeWidth={1.8}
                        />
                        {entry.label}
                    </MenuItem>
                ))}
                {!!extra?.length && <Divider sx={{ my: "4px !important" }} />}
                <MenuItem onClick={run(onDataSources)} sx={menuItemSx}>
                    <HugeiconsIcon
                        icon={DatabaseIcon}
                        size={18}
                        strokeWidth={1.8}
                    />
                    {t("aw_datasource_title")}
                </MenuItem>
                <MenuItem onClick={run(onExport)} sx={menuItemSx}>
                    <HugeiconsIcon
                        icon={FileDownloadIcon}
                        size={18}
                        strokeWidth={1.8}
                    />
                    {t("aw_export_title")}
                </MenuItem>
                <MenuItem onClick={run(onAbout)} sx={menuItemSx}>
                    <HugeiconsIcon
                        icon={InformationCircleIcon}
                        size={18}
                        strokeWidth={1.8}
                    />
                    {t("aw_about_title")}
                </MenuItem>
                {onLock && (
                    <MenuItem onClick={run(onLock)} sx={menuItemSx}>
                        <HugeiconsIcon
                            icon={LockKeyholeIcon}
                            size={18}
                            strokeWidth={1.8}
                        />
                        {t("aw_vault_lock_now")}
                    </MenuItem>
                )}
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
