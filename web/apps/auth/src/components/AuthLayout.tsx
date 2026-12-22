import { clearExtensionUnlock, isExtensionPopup } from "@/services/extension";
import {
    Cancel01Icon,
    Search01Icon,
    SquareLock01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, IconButton, InputBase, Stack } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { useBaseContext } from "ente-base/context";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useEffect, useRef } from "react";
import {
    controlDark,
    controlGap,
    controlHeight,
    controlIconSize,
    controlPaddingX,
    controlRadius,
    groundDark,
    groundLight,
    islandControlDark,
    islandControlLight,
    islandSurfaceDark,
    islandSurfaceLight,
    toolbarButtonSx,
    topBarSx,
} from "./auth-layout-styles";
import { AppMenu } from "./auth-workers/AppMenu";
import { appBrandName } from "./auth-workers/brand";
import { BrandLogo } from "./auth-workers/BrandLogo";

export { islandControlDark, islandControlLight, islandSurfaceLight };
interface AuthLayoutProps extends React.PropsWithChildren {
    searchTerm: string;
    onSearchTermChange: (term: string) => void;
}

export const AuthLayout: React.FC<AuthLayoutProps> = ({
    searchTerm,
    onSearchTermChange,
    children,
}) => (
    <Stack
        sx={(theme) => ({
            height: "100svh",
            backgroundColor: groundLight,
            ...theme.applyStyles("dark", { backgroundColor: groundDark }),
        })}
    >
        <TopBar {...{ searchTerm, onSearchTermChange }} />
        <Stack
            component="main"
            sx={(theme) => ({
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                [theme.breakpoints.up("sm")]: {
                    mx: 3,
                    mb: 3,
                    borderRadius: "20px",
                    backgroundColor: islandSurfaceLight,
                    ...theme.applyStyles("dark", {
                        backgroundColor: islandSurfaceDark,
                    }),
                },
            })}
        >
            {children}
        </Stack>
    </Stack>
);

interface TopBarProps {
    searchTerm: string;
    onSearchTermChange: (term: string) => void;
}

const TopBar: React.FC<TopBarProps> = ({ searchTerm, onSearchTermChange }) => (
    <Stack component="header" direction="row" sx={topBarSx}>
        <BrandLogo size={30} alt={appBrandName} lightVariant="light" />
        <Box sx={{ flex: 1, display: "flex", justifyContent: "flex-end" }}>
            <SearchField value={searchTerm} onChange={onSearchTermChange} />
        </Box>
        {isExtensionPopup() && <ExtensionLock />}
        <ToolbarMenu />
    </Stack>
);

interface SearchFieldProps {
    value: string;
    onChange: (value: string) => void;
}

const SearchField: React.FC<SearchFieldProps> = ({ value, onChange }) => {
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() == "k") {
                e.preventDefault();
                inputRef.current?.focus();
                inputRef.current?.select();
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, []);

    return (
        <Stack
            direction="row"
            sx={(theme) => ({
                width: { xs: "100%", sm: 488 },
                height: controlHeight,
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
            })}
        >
            <Box sx={{ display: "flex", color: "text.muted" }}>
                <HugeiconsIcon
                    icon={Search01Icon}
                    size={18}
                    strokeWidth={1.8}
                />
            </Box>
            <InputBase
                inputRef={inputRef}
                autoFocus
                fullWidth
                placeholder={t("auth_search_codes")}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key == "Escape") {
                        if (value) onChange("");
                        else inputRef.current?.blur();
                    }
                }}
                inputProps={{ "aria-label": t("auth_search_codes") }}
                sx={{ fontSize: 14, fontWeight: 500 }}
            />
            {value ? (
                <IconButton
                    size="small"
                    aria-label={t("clear_search")}
                    onClick={() => {
                        onChange("");
                        inputRef.current?.focus();
                    }}
                    sx={{ color: "text.muted" }}
                >
                    <HugeiconsIcon icon={Cancel01Icon} size={16} />
                </IconButton>
            ) : (
                <Box
                    component="kbd"
                    aria-hidden
                    sx={(theme) => ({
                        display: { xs: "none", sm: "flex" },
                        alignItems: "center",
                        flexShrink: 0,
                        height: 24,
                        mr: 0.5,
                        px: 0.75,
                        borderRadius: "6px",
                        fontFamily: "inherit",
                        fontSize: 12,
                        fontWeight: 600,
                        lineHeight: 1,
                        color: "text.muted",
                        backgroundColor: islandControlLight,
                        ...theme.applyStyles("dark", {
                            backgroundColor: islandControlDark,
                        }),
                    })}
                >
                    {searchShortcutLabel()}
                </Box>
            )}
        </Stack>
    );
};

const searchShortcutLabel = () =>
    /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

const ExtensionLock = () => {
    const { onGenericError } = useBaseContext();

    const handleLock = () => {
        void clearExtensionUnlock().then(
            () => window.location.reload(),
            onGenericError,
        );
    };

    return (
        <FocusVisibleButton
            color="secondary"
            aria-label={t("lock")}
            title={t("lock")}
            onClick={handleLock}
            sx={toolbarButtonSx}
        >
            <HugeiconsIcon
                icon={SquareLock01Icon}
                size={controlIconSize}
                strokeWidth={1.8}
            />
        </FocusVisibleButton>
    );
};

const ToolbarMenu: React.FC = () => {
    const router = useRouter();

    return (
        <AppMenu
            onTrash={() => void router.push("/vault?panel=trash")}
            onSettings={() => void router.push("/settings")}
            onLogout={() => void router.push("/logout")}
        />
    );
};
