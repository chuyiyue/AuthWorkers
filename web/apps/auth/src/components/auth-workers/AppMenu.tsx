import { Logout03Icon, MoreVerticalIcon, Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Divider, Menu, MenuItem } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useState } from "react";
import { popupPaperSx, toolButtonSx } from "./design";

interface AppMenuProps {
    /** Opens the settings screen, which holds every other entry. */
    onSettings: () => void;
    onLogout: () => void;
}

const menuItemSx = {
    gap: 1.25,
    mx: 0.5,
    px: 1.5,
    py: 1,
    borderRadius: "8px",
    fontSize: 13.5,
    fontWeight: 600,
};

/**
 * The signed-in app's one overflow menu, in the app bar of every screen.
 *
 * Roye 09:13 asked for the opposite of what this menu had grown into: keep it to
 * the fewest possible entries and move the rest into settings. It carries
 * exactly two — settings and sign-out. Every other destination (the code list,
 * data sources, export and backup, about, the guide, the vault's own sections)
 * is a row on the settings screen, in one flat list with no nesting.
 *
 * Sign-out stays here, separated, because it is an action and not a
 * destination: a settings page with a "sign out" row would be a page you open
 * to leave.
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
                sx={toolButtonSx}
            >
                <HugeiconsIcon
                    icon={MoreVerticalIcon}
                    size={17}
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
                        sx: [
                            popupPaperSx,
                            {
                                minWidth: {
                                    xs: "min(208px, calc(100vw - 24px))",
                                    sm: 208,
                                },
                            },
                        ],
                    },
                    list: { sx: { py: 0.5 } },
                }}
            >
                <MenuItem onClick={run(onSettings)} sx={menuItemSx}>
                    <HugeiconsIcon
                        icon={Settings01Icon}
                        size={17}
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
                        size={17}
                        strokeWidth={1.8}
                    />
                    {t("logout")}
                </MenuItem>
            </Menu>
        </>
    );
};
