import { rebuildVault } from "@/services/auth-workers/vault/ui-session";
import { Box, Stack, Typography } from "@mui/material";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useState } from "react";
import { fontSize, surfaceDark, surfaceLight } from "./design";
import { AppButton, Card, Notice, SectionHeader } from "./ui";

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
                    backgroundColor: surfaceLight,
                    boxShadow: "0 20px 48px rgba(0, 0, 0, 0.2)",
                    ...theme.applyStyles("dark", {
                        backgroundColor: surfaceDark,
                    }),
                })}
            >
                <Stack sx={{ gap: 0.5 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 700 }}>
                        {t("aw_vault_rebuild_confirm_title")}
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: fontSize.body,
                            fontWeight: 500,
                            lineHeight: "19px",
                            color: "text.muted",
                            textWrap: "pretty",
                        }}
                    >
                        {t("aw_vault_rebuild_confirm_body")}
                    </Typography>
                </Stack>
                {error && <Notice>{error}</Notice>}
                <Stack
                    direction="row"
                    sx={{ gap: 1, justifyContent: "flex-end" }}
                >
                    <AppButton
                        label={t("cancel")}
                        disabled={busy}
                        onClick={onCancel}
                    />
                    <AppButton
                        label={t("aw_vault_rebuild_confirm_action")}
                        tone="primary"
                        busy={busy}
                        onClick={onConfirm}
                    />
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
                    <AppButton label={t("aw_retry")} onClick={onRetry} />
                )}
                <AppButton
                    label={t("aw_vault_rebuild_action")}
                    tone="primary"
                    onClick={() => {
                        setError(undefined);
                        setOpen(true);
                    }}
                />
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
    <Card>
        <Stack sx={{ gap: 1 }}>
            <SectionHeader
                title={t("aw_vault_rebuild_title")}
                description={t("aw_vault_rebuild_body")}
            />
            <VaultRebuildActions onRetry={onRetry} />
        </Stack>
    </Card>
);
