import { rebuildVault } from "@/services/auth-workers/vault/ui-session";
import { Box, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useState } from "react";
import { AuthWorkersCard } from "./primitives";

const primaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 2,
    borderRadius: "10px",
    fontSize: 13,
    fontWeight: 700,
    textTransform: "none",
    color: "#fff",
    backgroundColor: theme.vars.palette.accent.main,
    "&:hover": { filter: "brightness(1.08)" },
    "&.Mui-disabled": { color: "text.faint", backgroundColor: "fill.faint" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
    ...theme.applyStyles("dark", { color: "#000" }),
});

const secondaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 1.75,
    borderRadius: "9px",
    fontSize: 12.5,
    fontWeight: 700,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "#f4f4f4",
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-disabled": { color: "text.faint", backgroundColor: "fill.faint" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: "#2b2b2b",
        "&:hover": { backgroundColor: "#333" },
    }),
});

const dangerButtonSx = (theme: Theme) => ({
    ...secondaryButtonSx(theme),
    color: "#fff",
    backgroundColor: theme.vars.palette.critical.main,
    "&:hover": { filter: "brightness(1.08)" },
    ...theme.applyStyles("dark", { color: "#fff" }),
});

/**
 * The confirmed rebuild path.
 *
 * The user has to pass through this dialog before any key is deleted: it says
 * what gets cleared (this deployment's vault) and what stays intact (the Ente
 * cloud data, which can be pulled back by binding again). A successful rebuild
 * goes straight into the Ente binding flow, because that is the destination the
 * recovery exists for.
 */
export const VaultRebuildDialog: React.FC<{
    open: boolean;
    busy: boolean;
    error?: string;
    onCancel: () => void;
    onConfirm: () => void;
}> = ({ open, busy, error, onCancel, onConfirm }) => {
    if (!open) return null;
    return (
        <Box
            data-testid="vault-rebuild-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("aw_vault_rebuild_confirm_title")}
            onClick={() => {
                if (!busy) onCancel();
            }}
            sx={(theme) => ({
                position: "fixed",
                inset: 0,
                zIndex: 40,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                p: 2,
                backgroundColor: "rgba(0, 0, 0, 0.32)",
                backdropFilter: "blur(2px)",
                ...theme.applyStyles("dark", {
                    backgroundColor: "rgba(0, 0, 0, 0.5)",
                }),
            })}
        >
            <Stack
                onClick={(event) => event.stopPropagation()}
                sx={(theme) => ({
                    width: "100%",
                    maxWidth: 400,
                    p: 2,
                    gap: 1.5,
                    borderRadius: "16px",
                    border: "1px solid",
                    borderColor: "stroke.faint",
                    backgroundColor: "#fff",
                    boxShadow: "0 20px 48px rgba(0, 0, 0, 0.2)",
                    ...theme.applyStyles("dark", {
                        backgroundColor: "#212121",
                    }),
                })}
            >
                <Stack sx={{ gap: 0.5 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 700 }}>
                        {t("aw_vault_rebuild_confirm_title")}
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
                        {t("aw_vault_rebuild_confirm_body")}
                    </Typography>
                </Stack>
                {error && (
                    <Typography
                        role="alert"
                        sx={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: "critical.main",
                        }}
                    >
                        {error}
                    </Typography>
                )}
                <Stack
                    direction="row"
                    sx={{ gap: 1, justifyContent: "flex-end" }}
                >
                    <FocusVisibleButton
                        color="secondary"
                        disabled={busy}
                        onClick={onCancel}
                        sx={secondaryButtonSx}
                    >
                        {t("cancel")}
                    </FocusVisibleButton>
                    <FocusVisibleButton
                        data-testid="vault-rebuild-confirm"
                        color="secondary"
                        disabled={busy}
                        onClick={onConfirm}
                        sx={dangerButtonSx}
                    >
                        {t("aw_vault_rebuild_confirm_action")}
                    </FocusVisibleButton>
                </Stack>
            </Stack>
        </Box>
    );
};

export const VaultRebuildActions: React.FC<{ onRetry?: () => void }> = ({
    onRetry,
}) => {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | undefined>();

    const confirm = useCallback(async () => {
        setBusy(true);
        setError(undefined);
        try {
            const result = await rebuildVault();
            if (!result.ok) {
                setError(t("aw_vault_rebuild_failed"));
                return;
            }
            setOpen(false);
            void router.push("/login-ente");
        } catch (e) {
            log.error("Failed to rebuild the vault", e);
            setError(t("aw_vault_rebuild_failed"));
        } finally {
            setBusy(false);
        }
    }, [router]);

    return (
        <>
            <Stack
                direction="row"
                sx={{ gap: 1, flexWrap: "wrap", alignItems: "center" }}
            >
                {onRetry && (
                    <FocusVisibleButton
                        color="secondary"
                        onClick={onRetry}
                        sx={secondaryButtonSx}
                    >
                        {t("aw_retry")}
                    </FocusVisibleButton>
                )}
                <FocusVisibleButton
                    color="primary"
                    onClick={() => {
                        setError(undefined);
                        setOpen(true);
                    }}
                    sx={primaryButtonSx}
                >
                    {t("aw_vault_rebuild_action")}
                </FocusVisibleButton>
            </Stack>
            <VaultRebuildDialog
                open={open}
                busy={busy}
                error={error}
                onCancel={() => setOpen(false)}
                onConfirm={() => void confirm()}
            />
        </>
    );
};

/** Full recovery card used when the data source screen cannot open the vault. */
export const VaultRecoveryCard: React.FC<{ onRetry?: () => void }> = ({
    onRetry,
}) => (
    <AuthWorkersCard>
        <Stack sx={{ gap: 1 }}>
            <Typography sx={{ fontSize: 14.5, fontWeight: 700 }}>
                {t("aw_vault_rebuild_title")}
            </Typography>
            <Typography
                sx={{
                    fontSize: 12.5,
                    fontWeight: 500,
                    lineHeight: "19px",
                    color: "text.muted",
                    textWrap: "pretty",
                }}
            >
                {t("aw_vault_rebuild_body")}
            </Typography>
            <VaultRebuildActions onRetry={onRetry} />
        </Stack>
    </AuthWorkersCard>
);
