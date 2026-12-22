import {
    Logout03Icon,
    MoreVerticalIcon,
    Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Divider, Menu, MenuItem } from "@mui/material";
import { t } from "i18next";
import React, { useState } from "react";
import { popupPaperSx } from "./design";
import { settingsDestinations } from "./navigation";
import { AppButton } from "./ui";

interface AppMenuProps {
    /** Opens the settings screen, which holds every other entry. */
    onSettings: () => void;
    onNavigate?: (href: string) => void;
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

export const AppMenu: React.FC<AppMenuProps> = ({
    onSettings,
    onNavigate,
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
            <AppButton
                iconOnly
                startIcon={MoreVerticalIcon}
                label={t("aw_more_menu")}
                aria-haspopup="menu"
                aria-expanded={!!anchorEl}
                onClick={(event) => setAnchorEl(event.currentTarget)}
            />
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
                {onNavigate &&
                    settingsDestinations.map(({ href, labelKey, icon }) => (
                        <MenuItem
                            key={href}
                            onClick={run(() => onNavigate(href))}
                            sx={menuItemSx}
                        >
                            <HugeiconsIcon
                                icon={icon}
                                size={17}
                                strokeWidth={1.8}
                            />
                            {t(labelKey)}
                        </MenuItem>
                    ))}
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
