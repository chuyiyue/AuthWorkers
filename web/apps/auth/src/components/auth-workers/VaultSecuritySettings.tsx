import { pinLength } from "@/services/auth-workers/vault/pin";
import {
    describeLockPolicy,
    idleChoices,
    maxIdleMinutes,
    type VaultLockPolicy,
} from "@/services/auth-workers/vault/unlock-policy";
import {
    changePassword,
    isUnlocked,
    lockPolicy,
    readLockPolicy,
    readPinStatus,
    removePin,
    saveLockPolicy,
    setPin,
    subscribeToLock,
} from "@/services/auth-workers/vault/vault-session";
import {
    Clock01Icon,
    EyeOffIcon,
    Key01Icon,
    LockPasswordIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    CircularProgress,
    MenuItem,
    Stack,
    TextField,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { passwordScore, strengthLabels } from "./password-strength";
import { AuthWorkersCard, InfoHint, SettingsSectionTitle } from "./primitives";

/**
 * The three settings that belong to the vault's lock: when it locks, why a PIN
 * can open it, and how the master password is changed.
 *
 * All three share one shape: a title with an ⓘ for the long explanation, one
 * short line of body text, then the controls. Anything longer than a sentence is
 * in the tooltip, never repeated under the control.
 */

const rowSx = () => ({
    px: 2,
    py: 1.75,
    gap: 1.5,
    borderTop: "1px solid",
    borderColor: "stroke.faint",
    "&:first-of-type": { borderTop: "none" },
});

const textFieldSx = {
    "& .MuiFormHelperText-root": {
        mx: 0,
        mt: 0.5,
        fontSize: 11.5,
        fontWeight: 500,
    },
};

const actionButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 34,
    px: 1.75,
    borderRadius: "9px",
    fontSize: 12.5,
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

const quietButtonSx = (theme: Theme) => ({
    ...actionButtonSx(theme),
    color: "text.base",
    backgroundColor: "#f4f4f4",
    "&:hover": { backgroundColor: "#ececec" },
    ...theme.applyStyles("dark", {
        backgroundColor: "#2b2b2b",
        "&:hover": { backgroundColor: "#333" },
    }),
});

const Feedback: React.FC<{ tone: "ok" | "error"; text: string }> = ({
    tone,
    text,
}) => (
    <Typography
        role={tone == "error" ? "alert" : "status"}
        sx={{
            fontSize: 12,
            fontWeight: 600,
            lineHeight: "18px",
            color: tone == "ok" ? "#027a48" : "critical.main",
            textWrap: "pretty",
        }}
    >
        {text}
    </Typography>
);

/* -------------------------------------------------------------------------- */
/* Lock timing                                                                */
/* -------------------------------------------------------------------------- */

export const LockPolicySettings: React.FC = () => {
    // The rule lives in KV, so it is fetched rather than read from a store this
    // browser owns: picking 15 minutes on the phone has to mean 15 minutes here.
    const [policy, setPolicy] = useState<VaultLockPolicy>(lockPolicy);
    const [loading, setLoading] = useState(true);
    const [customOpen, setCustomOpen] = useState(false);
    const [custom, setCustom] = useState("");
    const [feedback, setFeedback] = useState<
        { tone: "ok" | "error"; text: string } | undefined
    >();

    useEffect(() => {
        let cancelled = false;
        void readLockPolicy()
            .then((stored) => {
                if (!cancelled) setPolicy(stored);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const save = useCallback(async (next: VaultLockPolicy) => {
        setFeedback(undefined);
        try {
            const saved = await saveLockPolicy(next);
            setPolicy(saved);
            setFeedback({ tone: "ok", text: t("aw_vault_lock_saved") });
            // The open vault picks the rule up immediately: switching to "lock
            // in 5 minutes" has to mean five minutes, not five minutes after a
            // reload.
        } catch (e) {
            log.error("Failed to save the vault lock policy", e);
            setFeedback({ tone: "error", text: t("aw_vault_error_network") });
        }
    }, []);

    const idleValue = policy.idleMinutes ? String(policy.idleMinutes) : "off";

    const rule = useMemo(
        () =>
            describeLockPolicy(policy)
                .map((part) => t(part.key, part.values))
                .join(" · "),
        [policy],
    );

    const applyCustom = () => {
        const minutes = Number(custom);
        if (
            !Number.isSafeInteger(minutes) ||
            minutes < 1 ||
            minutes > maxIdleMinutes
        )
            return;
        void save({ ...policy, idleMinutes: minutes });
        setCustomOpen(false);
        setCustom("");
    };

    return (
        <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
            <Stack sx={rowSx}>
                <SettingsSectionTitle
                    icon={Clock01Icon}
                    title={t("aw_vault_lock_section")}
                    hint={t("aw_vault_lock_hint")}
                />
                <Typography
                    sx={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        lineHeight: "18px",
                        color: "text.muted",
                    }}
                >
                    {rule}
                </Typography>
            </Stack>
            <Stack sx={rowSx}>
                <FieldLabel text={t("aw_vault_lock_idle_label")} />
                <TextField
                    select
                    size="small"
                    fullWidth
                    value={customOpen ? "custom" : idleValue}
                    onChange={(e) => {
                        const value = e.target.value;
                        if (value == "custom") {
                            setCustomOpen(true);
                            return;
                        }
                        setCustomOpen(false);
                        void save({
                            ...policy,
                            idleMinutes: value == "off" ? 0 : Number(value),
                        });
                    }}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={textFieldSx}
                >
                    <MenuItem value="off">
                        {t("aw_vault_lock_idle_off")}
                    </MenuItem>
                    {idleChoices.map((minutes) => (
                        <MenuItem key={minutes} value={String(minutes)}>
                            {t("aw_vault_lock_idle_minutes", { minutes })}
                        </MenuItem>
                    ))}
                    <MenuItem value="custom">
                        {t("aw_vault_lock_idle_custom")}
                    </MenuItem>
                </TextField>
                {customOpen && (
                    <Stack
                        direction="row"
                        sx={{ gap: 1, alignItems: "center" }}
                    >
                        <TextField
                            size="small"
                            type="number"
                            value={custom}
                            onChange={(e) => setCustom(e.target.value)}
                            label={t("aw_vault_lock_idle_minutes_label")}
                            slotProps={{
                                htmlInput: {
                                    min: 1,
                                    max: maxIdleMinutes,
                                    inputMode: "numeric",
                                },
                                inputLabel: { shrink: true },
                            }}
                            sx={{ flex: 1, ...textFieldSx }}
                        />
                        <FocusVisibleButton
                            color="primary"
                            onClick={applyCustom}
                            disabled={
                                !custom ||
                                Number(custom) < 1 ||
                                Number(custom) > maxIdleMinutes
                            }
                            sx={actionButtonSx}
                        >
                            {t("aw_vault_lock_apply")}
                        </FocusVisibleButton>
                    </Stack>
                )}
                <ToggleRow
                    icon={EyeOffIcon}
                    label={t("aw_vault_lock_hidden_label")}
                    hint={t("aw_vault_lock_hidden_hint")}
                    checked={policy.lockOnHidden}
                    onChange={(checked) =>
                        void save({ ...policy, lockOnHidden: checked })
                    }
                />
                {feedback && <Feedback {...feedback} />}
                {loading && <CircularProgress size={14} />}
            </Stack>
        </AuthWorkersCard>
    );
};

const FieldLabel: React.FC<{ text: string; hint?: string }> = ({
    text,
    hint,
}) => (
    <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{text}</Typography>
        {hint && <InfoHint text={hint} />}
    </Stack>
);

/** One boolean rule: the row is the control, with the state spelled out. */
const ToggleRow: React.FC<{
    icon: typeof EyeOffIcon;
    label: string;
    hint: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}> = ({ icon, label, hint, checked, onChange }) => (
    <Box
        component="button"
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        sx={(theme) => ({
            display: "flex",
            alignItems: "center",
            gap: 1,
            width: "100%",
            p: 1.25,
            border: "1px solid",
            borderColor: checked ? "accent.main" : "stroke.faint",
            borderRadius: "10px",
            background: "transparent",
            font: "inherit",
            textAlign: "left",
            cursor: "pointer",
            backgroundColor: checked
                ? "rgba(150, 16, 214, 0.06)"
                : "transparent",
            "&:focus-visible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: 2,
            },
            ...theme.applyStyles("dark", {
                backgroundColor: checked
                    ? "rgba(199, 108, 255, 0.12)"
                    : "transparent",
            }),
        })}
    >
        <Box
            sx={{
                display: "flex",
                color: checked ? "accent.main" : "text.muted",
            }}
        >
            <HugeiconsIcon icon={icon} size={17} strokeWidth={1.8} />
        </Box>
        <Stack sx={{ flex: 1, minWidth: 0 }}>
            <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                    {label}
                </Typography>
                <InfoHint text={hint} />
            </Stack>
            <Typography
                sx={{
                    fontSize: 12,
                    fontWeight: 500,
                    color: checked ? "accent.main" : "text.muted",
                }}
            >
                {checked ? t("aw_vault_lock_on") : t("aw_vault_lock_off")}
            </Typography>
        </Stack>
    </Box>
);

/* -------------------------------------------------------------------------- */
/* PIN                                                                        */
/* -------------------------------------------------------------------------- */

type PinView =
    | { status: "loading" }
    | { status: "unavailable" }
    | { status: "idle"; configured: boolean; blocked: boolean }
    | { status: "composing"; configured: boolean };

export const VaultPinSettings: React.FC = () => {
    const [view, setView] = useState<PinView>({ status: "loading" });
    const [pin, setPinValue] = useState("");
    const [confirm, setConfirm] = useState("");
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState<
        { tone: "ok" | "error"; text: string } | undefined
    >();

    const refresh = useCallback(async () => {
        try {
            const status = await readPinStatus();
            setView(
                status
                    ? {
                          status: "idle",
                          configured: status.configured,
                          blocked: status.blocked,
                      }
                    : { status: "unavailable" },
            );
        } catch {
            setView({ status: "unavailable" });
        }
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const savePinNow = useCallback(async () => {
        if (busy) return;
        setFeedback(undefined);
        if (pin !== confirm) {
            setFeedback({ tone: "error", text: t("aw_vault_pin_mismatch") });
            return;
        }
        setBusy(true);
        try {
            await setPin(pin);
            setPinValue("");
            setConfirm("");
            setFeedback({ tone: "ok", text: t("aw_vault_pin_saved") });
            await refresh();
        } catch (e) {
            log.error("Failed to save the vault PIN", e);
            setFeedback({
                tone: "error",
                text: isLockedError(e)
                    ? t("aw_vault_pin_needs_unlock")
                    : t("aw_vault_error_network"),
            });
        } finally {
            setBusy(false);
        }
    }, [busy, confirm, pin, refresh]);

    const turnOff = useCallback(async () => {
        if (busy) return;
        setBusy(true);
        setFeedback(undefined);
        try {
            await removePin();
            setFeedback({ tone: "ok", text: t("aw_vault_pin_off_done") });
            await refresh();
        } catch (e) {
            log.error("Failed to remove the vault PIN", e);
            setFeedback({ tone: "error", text: t("aw_vault_error_network") });
        } finally {
            setBusy(false);
        }
    }, [busy, refresh]);

    const composing = view.status == "composing";
    const configured =
        view.status == "idle" || view.status == "composing"
            ? view.configured
            : false;

    return (
        <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
            <Stack sx={rowSx}>
                <SettingsSectionTitle
                    icon={Key01Icon}
                    title={t("aw_vault_pin_section")}
                    hint={t("aw_vault_pin_hint")}
                />
                {view.status == "loading" ? (
                    <CircularProgress size={16} />
                ) : view.status == "unavailable" ? (
                    <Typography
                        sx={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            color: "text.muted",
                        }}
                    >
                        {t("aw_vault_pin_needs_unlock")}
                    </Typography>
                ) : (
                    <Typography
                        sx={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            lineHeight: "18px",
                            color: "text.muted",
                        }}
                    >
                        {configured
                            ? view.status == "idle" && view.blocked
                                ? t("aw_vault_pin_state_blocked")
                                : t("aw_vault_pin_state_on")
                            : t("aw_vault_pin_state_off")}
                    </Typography>
                )}
            </Stack>

            {view.status == "idle" && (
                <Stack sx={rowSx}>
                    <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                        <FocusVisibleButton
                            color="primary"
                            onClick={() => {
                                setFeedback(undefined);
                                setView({ status: "composing", configured });
                            }}
                            sx={actionButtonSx}
                        >
                            {configured
                                ? t("aw_vault_pin_change")
                                : t("aw_vault_pin_set")}
                        </FocusVisibleButton>
                        {configured && (
                            <FocusVisibleButton
                                color="secondary"
                                onClick={() => void turnOff()}
                                disabled={busy}
                                sx={quietButtonSx}
                            >
                                {t("aw_vault_pin_off")}
                            </FocusVisibleButton>
                        )}
                    </Stack>
                </Stack>
            )}

            {composing && (
                <Stack component="form" sx={rowSx}>
                    <Typography
                        sx={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            lineHeight: "18px",
                            color: "text.muted",
                        }}
                    >
                        {t("aw_vault_pin_compose_body", {
                            min: pinLength.min,
                            max: pinLength.max,
                        })}
                    </Typography>
                    <TextField
                        size="small"
                        fullWidth
                        autoFocus
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        value={pin}
                        onChange={(e) =>
                            setPinValue(digitsOnly(e.target.value))
                        }
                        label={t("aw_vault_pin_label")}
                        slotProps={{
                            htmlInput: {
                                minLength: pinLength.min,
                                maxLength: pinLength.max,
                            },
                            inputLabel: { shrink: true },
                        }}
                        sx={textFieldSx}
                    />
                    <TextField
                        size="small"
                        fullWidth
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        value={confirm}
                        onChange={(e) => setConfirm(digitsOnly(e.target.value))}
                        label={t("aw_vault_pin_confirm")}
                        error={!!confirm && confirm != pin}
                        helperText={
                            confirm && confirm != pin
                                ? t("aw_vault_pin_mismatch")
                                : undefined
                        }
                        slotProps={{
                            htmlInput: { maxLength: pinLength.max },
                            inputLabel: { shrink: true },
                        }}
                        sx={textFieldSx}
                    />
                    <Stack direction="row" sx={{ gap: 1 }}>
                        <FocusVisibleButton
                            color="primary"
                            onClick={() => void savePinNow()}
                            disabled={
                                busy ||
                                pin.length < pinLength.min ||
                                pin != confirm
                            }
                            sx={actionButtonSx}
                        >
                            {busy
                                ? t("aw_vault_pin_saving")
                                : t("aw_vault_pin_save")}
                        </FocusVisibleButton>
                        <FocusVisibleButton
                            color="secondary"
                            onClick={() => {
                                setPinValue("");
                                setConfirm("");
                                setView({
                                    status: "idle",
                                    configured,
                                    blocked: false,
                                });
                            }}
                            sx={quietButtonSx}
                        >
                            {t("cancel")}
                        </FocusVisibleButton>
                    </Stack>
                </Stack>
            )}

            {feedback && (
                <Stack sx={rowSx}>
                    <Feedback {...feedback} />
                </Stack>
            )}
        </AuthWorkersCard>
    );
};

const digitsOnly = (value: string) => value.replace(/\D/gu, "");

const isLockedError = (error: unknown) =>
    (error as { status?: number } | undefined)?.status == 403 ||
    (error instanceof Error && /Unlock the vault/u.test(error.message));

/* -------------------------------------------------------------------------- */
/* Change password                                                            */
/* -------------------------------------------------------------------------- */

export const VaultPasswordSettings: React.FC = () => {
    const [open, setOpen] = useState(false);
    const [oldPassword, setOldPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState<
        { tone: "ok" | "error"; text: string } | undefined
    >();
    // A password change needs the vault open, because only then does this tab
    // hold the key that has to be re-wrapped.
    const [unlocked, setUnlocked] = useState(() => isUnlocked());

    useEffect(
        () =>
            subscribeToLock(() => {
                setUnlocked(isUnlocked());
            }),
        [],
    );

    const reset = () => {
        setOldPassword("");
        setNewPassword("");
        setConfirm("");
    };

    const submit = useCallback(async () => {
        if (busy) return;
        setFeedback(undefined);
        if (newPassword != confirm) {
            setFeedback({
                tone: "error",
                text: t("aw_vault_password_mismatch"),
            });
            return;
        }
        if (newPassword.length < 8) {
            setFeedback({ tone: "error", text: t("aw_vault_password_short") });
            return;
        }
        if (newPassword == oldPassword) {
            setFeedback({ tone: "error", text: t("aw_vault_password_same") });
            return;
        }
        setBusy(true);
        try {
            const result = await changePassword(oldPassword, newPassword);
            if (result.ok) {
                reset();
                setOpen(false);
                setFeedback({ tone: "ok", text: t("aw_vault_password_done") });
                return;
            }
            setFeedback({
                tone: "error",
                text: changeFailureText(result.failure),
            });
        } catch (e) {
            log.error("Failed to change the vault password", e);
            setFeedback({ tone: "error", text: t("aw_vault_error_network") });
        } finally {
            setBusy(false);
        }
    }, [busy, changePassword, confirm, newPassword, oldPassword]);

    const score = passwordScore(newPassword);
    const matches = newPassword.length > 0 && newPassword == confirm;

    return (
        <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
            <Stack sx={rowSx}>
                <SettingsSectionTitle
                    icon={LockPasswordIcon}
                    title={t("aw_vault_password_section")}
                    hint={t("aw_vault_password_hint")}
                />
                <Typography
                    sx={{
                        fontSize: 12.5,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "text.muted",
                    }}
                >
                    {t("aw_vault_password_body")}
                </Typography>
            </Stack>
            {!unlocked ? (
                <Stack sx={rowSx}>
                    <Typography
                        sx={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            lineHeight: "18px",
                            color: "text.muted",
                        }}
                    >
                        {t("aw_vault_password_needs_unlock")}
                    </Typography>
                </Stack>
            ) : !open ? (
                <Stack sx={rowSx}>
                    <FocusVisibleButton
                        color="primary"
                        onClick={() => {
                            setFeedback(undefined);
                            setOpen(true);
                        }}
                        sx={actionButtonSx}
                    >
                        {t("aw_vault_password_change")}
                    </FocusVisibleButton>
                </Stack>
            ) : (
                <Stack component="form" sx={rowSx}>
                    <TextField
                        size="small"
                        fullWidth
                        autoFocus
                        type="password"
                        autoComplete="current-password"
                        value={oldPassword}
                        onChange={(e) => setOldPassword(e.target.value)}
                        label={t("aw_vault_password_old")}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={textFieldSx}
                    />
                    <TextField
                        size="small"
                        fullWidth
                        type="password"
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        label={t("aw_vault_password_new")}
                        helperText={t(strengthLabels[score])}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={textFieldSx}
                    />
                    <TextField
                        size="small"
                        fullWidth
                        type="password"
                        autoComplete="new-password"
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        label={t("aw_vault_password_confirm")}
                        error={!!confirm && !matches}
                        helperText={
                            confirm && !matches
                                ? t("aw_vault_password_mismatch")
                                : undefined
                        }
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={textFieldSx}
                    />
                    <Stack direction="row" sx={{ gap: 1 }}>
                        <FocusVisibleButton
                            color="primary"
                            onClick={() => void submit()}
                            disabled={
                                busy ||
                                !oldPassword ||
                                newPassword.length < 8 ||
                                !matches
                            }
                            sx={actionButtonSx}
                        >
                            {busy
                                ? t("aw_vault_password_saving")
                                : t("aw_vault_password_save")}
                        </FocusVisibleButton>
                        <FocusVisibleButton
                            color="secondary"
                            onClick={() => {
                                reset();
                                setOpen(false);
                                setFeedback(undefined);
                            }}
                            sx={quietButtonSx}
                        >
                            {t("cancel")}
                        </FocusVisibleButton>
                    </Stack>
                </Stack>
            )}
            {feedback && (
                <Stack sx={rowSx}>
                    <Feedback {...feedback} />
                </Stack>
            )}
        </AuthWorkersCard>
    );
};

const changeFailureText = (failure: string) => {
    switch (failure) {
        case "invalid":
            return t("aw_vault_unlock_invalid");
        case "mismatch":
            return t("aw_vault_password_mismatch");
        case "weak":
            return t("aw_vault_password_short");
        case "locked":
            return t("aw_vault_error_locked");
        case "conflict":
            return t("aw_vault_password_conflict");
        default:
            return t("aw_vault_error_network");
    }
};
