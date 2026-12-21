import { pinLength } from "@/services/auth-workers/vault/pin";
import {
    createVaultWithPassword,
    unlockWithPassword,
    unlockWithPinCode,
    type PinFailure,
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

/** A 6-digit PIN, or the master password. The PIN is offered, never forced. */
export const VaultLocked: React.FC<{
    /** The login screen handed over a password the vault refused. */
    warnVaultPasswordDiffers: boolean;
    /** This device has a PIN record and was not locked by hand. */
    pinAvailable?: boolean;
    /** Set when the vault was locked by hand: only the password opens it. */
    masterOnly?: boolean;
    onUnlocked: () => void;
}> = ({
    warnVaultPasswordDiffers,
    pinAvailable = false,
    masterOnly = false,
    onUnlocked,
}) => {
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<VaultFailure>();
    const [withPin, setWithPin] = useState(pinAvailable && !masterOnly);
    const [pin, setPin] = useState("");
    const [pinFailure, setPinFailure] = useState<PinFailure>();
    const [attemptsLeft, setAttemptsLeft] = useState<number | undefined>(
        undefined,
    );
    const [lockedUntil, setLockedUntil] = useState<number | undefined>(
        undefined,
    );

    const submitPin = useCallback(async () => {
        if (pin.length < pinLength.min || busy) return;
        setBusy(true);
        setPinFailure(undefined);
        try {
            const result = await unlockWithPinCode(pin);
            setPin("");
            if (result.ok) {
                onUnlocked();
                return;
            }
            setPinFailure(result.failure);
            setAttemptsLeft(result.attemptsRemaining);
            setLockedUntil(result.lockedUntil);
            if (result.failure == "master_required") setWithPin(false);
        } catch (e) {
            log.error("PIN unlock threw", e);
            setPin("");
            setPinFailure("unknown");
        } finally {
            setBusy(false);
        }
    }, [busy, onUnlocked, pin]);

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

    if (withPin && !lockedUntil)
        return (
            <UnlockCard
                icon={LockPasswordIcon}
                title={t("aw_vault_locked_title")}
                body={t("aw_vault_pin_unlock_body")}
                hint={t("aw_vault_pin_unlock_hint")}
                pinMode
                footer={pinFailureText(pinFailure, attemptsLeft)}
                {...{ password: pin, busy }}
                setPassword={(value) => setPin(digitsOnly(value))}
                failure={pinFailure == "invalid" ? "invalid" : undefined}
                pinFailure={pinFailure}
                submitLabel={t("aw_vault_pin_unlock_submit")}
                submittingLabel={t("aw_vault_unlock_submitting")}
                onSubmit={() => void submitPin()}
                altLabel={t("aw_vault_pin_use_password")}
                onAlt={() => {
                    setPin("");
                    setPinFailure(undefined);
                    setWithPin(false);
                }}
            />
        );

    return (
        <UnlockCard
            icon={LockPasswordIcon}
            title={t("aw_vault_locked_title")}
            body={
                masterOnly
                    ? t("aw_vault_locked_body_manual")
                    : t("aw_vault_locked_body")
            }
            hint={
                masterOnly
                    ? t("aw_vault_locked_hint_manual")
                    : warnVaultPasswordDiffers
                      ? t("aw_vault_locked_hint")
                      : t("aw_vault_locked_hint")
            }
            footer={
                lockedUntil
                    ? t("aw_vault_pin_locked_until", {
                          time: new Date(lockedUntil).toLocaleTimeString(),
                      })
                    : warnVaultPasswordDiffers
                      ? t("aw_vault_password_differs")
                      : undefined
            }
            {...{ password, setPassword, busy, failure }}
            submitLabel={t("aw_vault_unlock_submit")}
            submittingLabel={t("aw_vault_unlock_submitting")}
            onSubmit={() => void submit()}
            altLabel={
                pinAvailable && !masterOnly
                    ? t("aw_vault_pin_use_pin")
                    : undefined
            }
            onAlt={() => {
                setWithPin(true);
                setLockedUntil(undefined);
            }}
        />
    );
};

const digitsOnly = (value: string) => value.replace(/\D/gu, "");

const pinFailureText = (
    failure: PinFailure | undefined,
    attemptsLeft: number | undefined,
) => {
    switch (failure) {
        case "invalid":
            return attemptsLeft === undefined
                ? t("aw_vault_pin_invalid")
                : t("aw_vault_pin_invalid_left", { count: attemptsLeft });
        case "locked":
            return t("aw_vault_pin_locked");
        case "master_required":
            return t("aw_vault_pin_needs_password");
        case "network":
            return t("aw_vault_error_network");
        case "format":
            return t("aw_vault_pin_format", {
                min: pinLength.min,
                max: pinLength.max,
            });
        default:
            return undefined;
    }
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
    /** Renders a numeric field and hides the password affordances. */
    pinMode?: boolean;
    pinFailure?: PinFailure;
    /** Optional second path, e.g. "use the PIN instead". */
    altLabel?: string;
    onAlt?: () => void;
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
    pinMode = false,
    pinFailure,
    altLabel,
    onAlt,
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
            label={
                pinMode ? t("aw_vault_pin_label") : t("aw_vault_password_label")
            }
            size="small"
            fullWidth
            autoFocus
            autoComplete={pinMode ? "off" : "current-password"}
            disabled={busy || (!pinMode && pinFailure == "locked")}
            error={!!failure || !!pinFailure}
            helperText={
                failure
                    ? failureMessage(failure)
                    : pinMode && pinFailure
                      ? pinFailureText(pinFailure, undefined)
                      : undefined
            }
            slotProps={{
                htmlInput: pinMode
                    ? {
                          inputMode: "numeric",
                          maxLength: pinLength.max,
                          pattern: "[0-9]*",
                      }
                    : {},
                inputLabel: { shrink: true },
            }}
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

        {altLabel && onAlt && (
            <Box
                component="button"
                type="button"
                onClick={onAlt}
                disabled={busy}
                sx={{
                    border: "none",
                    background: "transparent",
                    font: "inherit",
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: "accent.main",
                    cursor: "pointer",
                    p: 0,
                    textAlign: "center",
                    "&:focus-visible": {
                        outline: "2px solid",
                        outlineColor: "accent.main",
                        outlineOffset: 2,
                    },
                }}
            >
                {altLabel}
            </Box>
        )}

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
