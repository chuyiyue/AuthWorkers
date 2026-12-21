import {
    ArrowRight01Icon,
    CloudIcon,
    PlugIcon,
    Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";

interface DataSourceFooterProps {
    /** Rendered inside the empty state, where there is no grid above it. */
    empty?: boolean;
}

/**
 * Bottom-of-grid hint replacing upstream's "get the mobile app" prompt. Codes
 * here are read-only, so editing happens in Ente and every change arrives
 * through the bound data source; the footer states that and links to the two
 * screens that matter.
 */
export const DataSourceFooter: React.FC<DataSourceFooterProps> = ({
    empty,
}) => {
    const router = useRouter();

    return (
        <Stack
            sx={{
                gap: 1.5,
                alignItems: "center",
                textAlign: "center",
                px: 2,
                py: empty ? 4 : 0,
            }}
        >
            <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                <Box aria-hidden sx={{ display: "flex", color: "text.faint" }}>
                    <HugeiconsIcon
                        icon={empty ? PlugIcon : CloudIcon}
                        size={18}
                        strokeWidth={1.8}
                    />
                </Box>
                <Typography
                    sx={{ fontSize: 13, fontWeight: 500, color: "text.muted" }}
                >
                    {empty
                        ? t("aw_grid_empty_not_bound")
                        : t("aw_grid_edit_in_ente")}
                </Typography>
            </Stack>
            <Stack
                direction="row"
                sx={{ gap: 1, flexWrap: "wrap", justifyContent: "center" }}
            >
                <FocusVisibleButton
                    color="secondary"
                    onClick={() => void router.push("/data-sources")}
                    startIcon={
                        <Box
                            component="span"
                            sx={{ display: "flex", color: "accent.main" }}
                        >
                            <HugeiconsIcon
                                icon={CloudIcon}
                                size={16}
                                strokeWidth={2}
                            />
                        </Box>
                    }
                    sx={footerButtonSx}
                >
                    {t("aw_datasource_title")}
                </FocusVisibleButton>
                <FocusVisibleButton
                    color="secondary"
                    onClick={() => void router.push("/settings")}
                    startIcon={
                        <Box
                            component="span"
                            sx={{ display: "flex", color: "text.muted" }}
                        >
                            <HugeiconsIcon
                                icon={Settings01Icon}
                                size={16}
                                strokeWidth={2}
                            />
                        </Box>
                    }
                    endIcon={
                        <Box
                            component="span"
                            sx={{ display: "flex", color: "text.faint" }}
                        >
                            <HugeiconsIcon
                                icon={ArrowRight01Icon}
                                size={14}
                                strokeWidth={2}
                            />
                        </Box>
                    }
                    sx={footerButtonSx}
                >
                    {t("settings")}
                </FocusVisibleButton>
            </Stack>
        </Stack>
    );
};

const footerButtonSx = (theme: import("@mui/material").Theme) => ({
    minWidth: 0,
    height: 40,
    px: 2,
    borderRadius: "12px",
    fontSize: 13,
    fontWeight: 700,
    color: "text.base",
    textTransform: "none",
    backgroundColor: "rgba(0, 0, 0, 0.05)",
    "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.09)" },
    "& .MuiButton-startIcon": { mr: 1 },
    ...theme.applyStyles("dark", {
        backgroundColor: "#0a0a0a",
        "&:hover": { backgroundColor: "#000" },
    }),
});
