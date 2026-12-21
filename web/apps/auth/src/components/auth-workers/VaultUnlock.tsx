import {
    createVaultWithPassword,
    unlockWithPassword,
    type VaultFailure,
} from "@/services/auth-workers/vault/ui-session";
import { LockPasswordIcon, ShieldKeyIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, TextField, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useState } from "react";
import { InfoHint } from "./primitives";

/**
 * Two screens that look the same because they ask the same question:
 *
 * - `VaultLocked` is a reload or a returning tab. The vault exists and the
 *   password is gone from memory; typing it again re-derives the key.
 * - `VaultNotInitialized` is the first run. The same password creates the
 *   vault, which is why the screen says out loud that forgetting it means the
 *   codes are gone: there is no reset, by design.
 *
 * Both fields are uncontrolled towards the outside world: the value lives in
 * this component and is cleared the instant the request returns.
 */

const failureMessage = (failure: VaultFailure) => {
    switch (failure) {
        case "invalid":
            return t("aw_vault_unlock_invalid");
        case "not_initialized":
            return t("aw_vault_unlock_not_initialized");
        case "network":
            return t("aw_vault_error_network");
        default:
            return t("aw_vault_unlock_failed");
    }
};

export const VaultLocked: React.FC<{
    /** The login screen handed over a password the vault refused. */
    warnVaultPasswordDiffers: boolean;
    onUnlocked: () => void;
}> = ({ warnVaultPasswordDiffers, onUnlocked }) => {
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<VaultFailure>();

    const submit = useCallback(async () => {
        if (!password || busy) return;
        setBusy(true);
        setFailure(undefined);
        try {
            const result = await unlockWithPassword(password);
            // Whatever happened, the component stops holding the value.
            setPassword("");
            if (!result.ok) {
                setFailure(result.failure);
                return;
            }
            onUnlocked();
        } catch (e) {
            log.error("Vault unlock threw", e);
            setPassword("");
            setFailure("unknown");
        } finally {
            setBusy(false);
        }
    }, [busy, onUnlocked, password]);

    return (
        <UnlockCard
            icon={LockPasswordIcon}
            title={t("aw_vault_locked_title")}
            body={t("aw_vault_locked_body")}
            hint={t("aw_vault_locked_hint")}
            footer={
                warnVaultPasswordDiffers
                    ? t("aw_vault_password_differs")
                    : undefined
            }
            {...{ password, setPassword, busy, failure }}
            submitLabel={t("aw_vault_unlock_submit")}
            submittingLabel={t("aw_vault_unlock_submitting")}
            onSubmit={() => void submit()}
        />
    );
};

export const VaultNotInitialized: React.FC<{
    /** True when the admin password was handed over and can be reused. */
    adminPasswordAvailable: boolean;
    onCreated: () => void;
}> = ({ adminPasswordAvailable, onCreated }) => {
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<VaultFailure>();

    const submit = useCallback(async () => {
        if ((!password && !adminPasswordAvailable) || busy) return;
        setBusy(true);
        setFailure(undefined);
        try {
            await createVaultWithPassword(password);
            setPassword("");
            onCreated();
        } catch (e) {
            log.error("Vault creation threw", e);
            setPassword("");
            setFailure("unknown");
        } finally {
            setBusy(false);
        }
    }, [adminPasswordAvailable, busy, onCreated, password]);

    return (
        <UnlockCard
            icon={ShieldKeyIcon}
            title={t("aw_vault_init_title")}
            body={t("aw_vault_init_body")}
            hint={t("aw_vault_init_hint")}
            warning={
                adminPasswordAvailable
                    ? t("aw_vault_init_same_password")
                    : t("aw_vault_init_forget_warning")
            }
            {...{ password, setPassword, busy, failure }}
            allowEmpty={adminPasswordAvailable}
            submitLabel={t("aw_vault_init_submit")}
            submittingLabel={t("aw_vault_init_submitting")}
            onSubmit={() => void submit()}
        />
    );
};

interface UnlockCardProps {
    icon: typeof ShieldKeyIcon;
    title: string;
    body: string;
    hint: string;
    footer?: string;
    warning?: string;
    password: string;
    setPassword: (value: string) => void;
    busy: boolean;
    failure: VaultFailure | undefined;
    submitLabel: string;
    allowEmpty?: boolean;
    submittingLabel: string;
    onSubmit: () => void;
}

const UnlockCard: React.FC<UnlockCardProps> = ({
    icon,
    title,
    body,
    hint,
    footer,
    warning,
    password,
    setPassword,
    busy,
    failure,
    submitLabel,
    allowEmpty = false,
    submittingLabel,
    onSubmit,
}) => (
    <Stack
        component="form"
        onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
        }}
        sx={(theme) => ({
            my: { xs: 3, sm: 6 },
            mx: "auto",
            width: "100%",
            maxWidth: 440,
            p: 2.5,
            gap: 2,
            borderRadius: "18px",
            border: "1px solid",
            borderColor: "stroke.faint",
            backgroundColor: "#fff",
            ...theme.applyStyles("dark", { backgroundColor: "#212121" }),
        })}
    >
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
            <Box
                aria-hidden
                sx={(theme) => ({
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 44,
                    height: 44,
                    flexShrink: 0,
                    borderRadius: "13px",
                    color: "accent.main",
                    backgroundColor: "rgba(150, 16, 214, 0.09)",
                    ...theme.applyStyles("dark", {
                        backgroundColor: "rgba(199, 108, 255, 0.16)",
                    }),
                })}
            >
                <HugeiconsIcon icon={icon} size={22} strokeWidth={1.7} />
            </Box>
            <Stack sx={{ gap: 0.5, minWidth: 0 }}>
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    <Typography sx={{ fontSize: 16, fontWeight: 700 }}>
                        {title}
                    </Typography>
                    <InfoHint text={hint} />
                </Stack>
                <Typography
                    sx={{
                        fontSize: 13,
                        fontWeight: 500,
                        lineHeight: "20px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {body}
                </Typography>
            </Stack>
        </Stack>

        {warning && (
            <Typography
                sx={{
                    px: 1.25,
                    py: 1,
                    borderRadius: "9px",
                    fontSize: 12,
                    fontWeight: 500,
                    lineHeight: "18px",
                    color: "#b54708",
                    backgroundColor: "rgba(247, 144, 9, 0.09)",
                    textWrap: "pretty",
                }}
            >
                {warning}
            </Typography>
        )}

        <TextField
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            label={t("aw_vault_password_label")}
            size="small"
            fullWidth
            autoFocus
            autoComplete="current-password"
            disabled={busy}
            error={!!failure}
            helperText={failure ? failureMessage(failure) : undefined}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{
                "& .MuiFormHelperText-root": {
                    mx: 0,
                    mt: 0.5,
                    fontSize: 11.5,
                    fontWeight: 500,
                },
            }}
        />

        <FocusVisibleButton
            color="primary"
            type="submit"
            disabled={(!password && !allowEmpty) || busy}
            sx={primaryButtonSx}
        >
            {busy ? submittingLabel : submitLabel}
        </FocusVisibleButton>

        {footer && (
            <Typography
                role="alert"
                sx={{
                    fontSize: 12,
                    fontWeight: 500,
                    lineHeight: "18px",
                    color: "critical.main",
                    textWrap: "pretty",
                }}
            >
                {footer}
            </Typography>
        )}
    </Stack>
);

const primaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 40,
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
});
