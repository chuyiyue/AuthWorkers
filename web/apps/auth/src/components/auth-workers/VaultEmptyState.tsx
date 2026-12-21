import { Add01Icon, ShieldKeyIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React from "react";

/**
 * First run, before there is anything to list. One action — add a code — and one
 * sentence about where the codes go, because "encrypted, in this deployment's
 * KV" is the whole reason to use this instead of the Ente app. The technical
 * detail is available on demand rather than in the way.
 */
export const VaultEmptyState: React.FC<{ onAdd: () => void }> = ({ onAdd }) => (
    <Stack
        sx={(theme) => ({
            my: { xs: 3, sm: 6 },
            mx: "auto",
            width: "100%",
            maxWidth: 460,
            alignItems: "center",
            textAlign: "center",
            px: 2,
            py: 4,
            gap: 2,
            borderRadius: "18px",
            border: "1px dashed",
            borderColor: "stroke.muted",
            ...theme.applyStyles("dark", { borderColor: "#333" }),
        })}
    >
        <Box
            aria-hidden
            sx={(theme) => ({
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 56,
                height: 56,
                borderRadius: "16px",
                color: "accent.main",
                backgroundColor: "rgba(150, 16, 214, 0.09)",
                ...theme.applyStyles("dark", {
                    backgroundColor: "rgba(199, 108, 255, 0.16)",
                }),
            })}
        >
            <HugeiconsIcon icon={ShieldKeyIcon} size={28} strokeWidth={1.7} />
        </Box>
        <Stack sx={{ gap: 0.75 }}>
            <Typography sx={{ fontSize: 17, fontWeight: 700 }}>
                {t("aw_vault_empty_title")}
            </Typography>
            <Typography
                sx={{
                    fontSize: 13,
                    fontWeight: 500,
                    lineHeight: "20px",
                    color: "text.muted",
                    textWrap: "pretty",
                }}
            >
                {t("aw_vault_empty_body")}
            </Typography>
        </Stack>
        <FocusVisibleButton
            color="primary"
            onClick={onAdd}
            startIcon={
                <Box component="span" sx={{ display: "flex" }}>
                    <HugeiconsIcon
                        icon={Add01Icon}
                        size={16}
                        strokeWidth={2.4}
                    />
                </Box>
            }
            sx={primaryButtonSx}
        >
            {t("aw_vault_add_action")}
        </FocusVisibleButton>
        <Typography
            sx={{
                fontSize: 11.5,
                fontWeight: 500,
                lineHeight: "17px",
                color: "text.faint",
                textWrap: "pretty",
            }}
        >
            {t("aw_vault_empty_footnote")}
        </Typography>
    </Stack>
);

const primaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 40,
    px: 2.25,
    borderRadius: "10px",
    fontSize: 13,
    fontWeight: 700,
    textTransform: "none",
    color: "#fff",
    backgroundColor: theme.vars.palette.accent.main,
    "&:hover": { filter: "brightness(1.08)" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
});
