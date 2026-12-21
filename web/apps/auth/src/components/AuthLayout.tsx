import { clearExtensionUnlock, isExtensionPopup } from "@/services/extension";
import {
    Cancel01Icon,
    Search01Icon,
    SquareLock01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, IconButton, InputBase, Stack, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { useBaseContext } from "ente-base/context";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useEffect, useRef } from "react";
import { appBrandName } from "./auth-workers/brand";
import { BrandLogo } from "./auth-workers/BrandLogo";
import { AppMenu } from "./auth-workers/primitives";

export const islandSurfaceLight = "#fff";
const islandSurfaceDark = "#212121";
const controlDark = "#212121";
export const islandControlLight = "#f4f4f4";
export const islandControlDark = "#161616";
export const groundLight = "#f4f4f4";
export const groundDark = "#161616";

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
    <Stack
        component="header"
        direction="row"
        sx={{
            flexShrink: 0,
            alignItems: "center",
            gap: 1.5,
            px: { xs: 2, sm: 3 },
            py: { xs: 1.5, sm: 2 },
        }}
    >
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
                height: 40,
                pl: 1.5,
                pr: 0.5,
                gap: 1,
                alignItems: "center",
                borderRadius: "12px",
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
                size={18}
                strokeWidth={1.8}
            />
        </FocusVisibleButton>
    );
};

/**
 * The toolbar overflow is this app's menu, not an Ente account menu: codes come
 * from a bound data source, so there is no Ente identity to show or manage
 * here. The destinations are the flat ones — data sources, export, about and
 * signing out — with no settings hub in between.
 */
const ToolbarMenu: React.FC = () => {
    const router = useRouter();

    return (
        <AppMenu
            onDataSources={() => void router.push("/data-sources")}
            onExport={() => void router.push("/export")}
            onAbout={() => void router.push("/about")}
            onLogout={() => void router.push("/logout")}
        />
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
    backgroundColor: islandSurfaceLight,
    "&:hover": { backgroundColor: "#ececec" },
    ...theme.applyStyles("dark", {
        backgroundColor: controlDark,
        "&:hover": { backgroundColor: "#2b2b2b" },
    }),
});
