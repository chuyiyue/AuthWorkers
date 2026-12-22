import {
    Delete02Icon,
    Logout03Icon,
    MoreVerticalIcon,
    Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Divider, Menu, MenuItem } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useState } from "react";
import {
    accountMenuItemSx,
    accountMenuPaperSx,
    controlIconSize,
    toolbarButtonSx,
} from "../auth-layout-styles";

interface AppMenuProps {
    onTrash: () => void;
    onSettings: () => void;
    onLogout: () => void;
}

export const AppMenu: React.FC<AppMenuProps> = ({
    onTrash,
    onSettings,
    onLogout,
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
                aria-haspopup="menu"
                aria-expanded={!!anchorEl}
                title={t("aw_more_menu")}
                onClick={(event) => setAnchorEl(event.currentTarget)}
                sx={toolbarButtonSx}
            >
                <HugeiconsIcon
                    icon={MoreVerticalIcon}
                    size={controlIconSize}
                    strokeWidth={2}
                />
            </FocusVisibleButton>
            <Menu
                anchorEl={anchorEl}
                open={!!anchorEl}
                onClose={close}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                slotProps={{
                    paper: { sx: accountMenuPaperSx },
                    list: { sx: { py: 0.5 } },
                }}
            >
                <MenuItem onClick={run(onTrash)} sx={accountMenuItemSx}>
                    <HugeiconsIcon
                        icon={Delete02Icon}
                        size={18}
                        strokeWidth={1.8}
                    />
                    {t("aw_vault_trash")}
                </MenuItem>
                <MenuItem onClick={run(onSettings)} sx={accountMenuItemSx}>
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
                    sx={{ ...accountMenuItemSx, color: "critical.main" }}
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
