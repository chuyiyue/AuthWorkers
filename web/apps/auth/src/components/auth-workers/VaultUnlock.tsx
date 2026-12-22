import {
    createVaultNow,
    migrateVault,
    type CreateVaultFailure,
    type MigrationFailure,
} from "@/services/auth-workers/vault/ui-session";
import { Add01Icon, LockPasswordIcon, ShieldKeyIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, TextField, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useState } from "react";
import { InfoHint } from "./primitives";

/**
 * The two screens that stand between signing in and the codes.
 *
 * Neither of them was in the design before Roye removed the vault password on
 * 2026-12-22 09:11. The old screens asked for a vault password on every load,
 * then offered a PIN, then a lock policy — all three are gone, because the
 * account sign-in is the only credential now.
 *
 * What is left:
 *
 * - `VaultNotInitialized` — there is no vault yet. It creates one on a click.
 *   There is no password to pick and nothing to remember, so the screen says
 *   so instead of pretending there is.
 * - `VaultMigration` — the vault was created before the change and its key is
 *   still sealed under the vault password of that time. It asks for that one
 *   password, once, and then never again.
 */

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

const cardSx = (theme: Theme) => ({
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
});

const iconSx = (theme: Theme) => ({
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
});

const createFailureText = (failure: CreateVaultFailure) => {
    switch (failure) {
        case "conflict":
            return t("aw_vault_create_conflict");
        case "unreadable":
            return t("aw_vault_key_unreadable");
        default:
            return t("aw_vault_error_network");
    }
};

const migrationFailureText = (failure: MigrationFailure) => {
    switch (failure) {
        case "invalid":
            return t("aw_vault_migrate_invalid");
        case "conflict":
            return t("aw_vault_migrate_conflict");
        default:
            return t("aw_vault_error_network");
    }
};

/**
 * First run: no vault exists yet.
 *
 * One button, because there is nothing to fill in. The button shows what it is
 * doing while it works, and the screen reports a failure in place rather than
 * navigating away.
 */
export const VaultNotInitialized: React.FC<{ onCreated: () => void }> = ({
    onCreated,
}) => {
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<CreateVaultFailure>();

    const create = useCallback(async () => {
        if (busy) return;
        setBusy(true);
        setFailure(undefined);
        try {
            const result = await createVaultNow();
            if (!result.ok) {
                setFailure(result.failure);
                return;
            }
            onCreated();
        } catch (e) {
            log.error("Vault creation threw", e);
            setFailure("network");
        } finally {
            setBusy(false);
        }
    }, [busy, onCreated]);

    return (
        <Stack sx={cardSx}>
            <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
                <Box aria-hidden sx={iconSx}>
                    <HugeiconsIcon
                        icon={ShieldKeyIcon}
                        size={22}
                        strokeWidth={1.7}
                    />
                </Box>
                <Stack sx={{ gap: 0.5, minWidth: 0 }}>
                    <Stack
                        direction="row"
                        sx={{ gap: 0.5, alignItems: "center" }}
                    >
                        <Typography sx={{ fontSize: 16, fontWeight: 700 }}>
                            {t("aw_vault_init_title")}
                        </Typography>
                        <InfoHint text={t("aw_vault_init_hint")} />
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
                        {t("aw_vault_init_body")}
                    </Typography>
                </Stack>
            </Stack>

            <FocusVisibleButton
                color="primary"
                onClick={() => void create()}
                disabled={busy}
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
                {busy
                    ? t("aw_vault_init_submitting")
                    : t("aw_vault_init_submit")}
            </FocusVisibleButton>

            {failure && (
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
                    {createFailureText(failure)}
                </Typography>
            )}
        </Stack>
    );
};

/**
 * The one-time migration prompt.
 *
 * It says what it is asking for and why, because this is the last time anyone
 * types a vault password: the vault was created under one, and its key cannot
 * be opened without it. A wrong password reports itself and leaves the vault
 * exactly as it was, so the user can try again; the stored old wrap is only
 * replaced after the new one is filed.
 */
export const VaultMigration: React.FC<{ onMigrated: () => void }> = ({
    onMigrated,
}) => {
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<MigrationFailure>();

    const submit = useCallback(async () => {
        if (!password || busy) return;
        setBusy(true);
        setFailure(undefined);
        try {
            const result = await migrateVault(password);
            // Whatever happened, the field stops holding the value: it is the
            // last time it is ever needed.
            setPassword("");
            if (!result.ok) {
                setFailure(result.failure);
                return;
            }
            onMigrated();
        } catch (e) {
            log.error("Vault migration threw", e);
            setPassword("");
            setFailure("network");
        } finally {
            setBusy(false);
        }
    }, [busy, onMigrated, password]);

    return (
        <Stack
            component="form"
            onSubmit={(e) => {
                e.preventDefault();
                void submit();
            }}
            sx={cardSx}
        >
            <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
                <Box aria-hidden sx={iconSx}>
                    <HugeiconsIcon
                        icon={LockPasswordIcon}
                        size={22}
                        strokeWidth={1.7}
                    />
                </Box>
                <Stack sx={{ gap: 0.5, minWidth: 0 }}>
                    <Stack
                        direction="row"
                        sx={{ gap: 0.5, alignItems: "center" }}
                    >
                        <Typography sx={{ fontSize: 16, fontWeight: 700 }}>
                            {t("aw_vault_migrate_title")}
                        </Typography>
                        <InfoHint text={t("aw_vault_migrate_hint")} />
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
                        {t("aw_vault_migrate_body")}
                    </Typography>
                </Stack>
            </Stack>

            <TextField
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                label={t("aw_vault_migrate_label")}
                size="small"
                fullWidth
                autoFocus
                autoComplete="current-password"
                disabled={busy}
                error={!!failure}
                helperText={
                    failure ? migrationFailureText(failure) : undefined
                }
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
                disabled={!password || busy}
                sx={primaryButtonSx}
            >
                {busy
                    ? t("aw_vault_migrate_submitting")
                    : t("aw_vault_migrate_submit")}
            </FocusVisibleButton>
        </Stack>
    );
};

/**
 * The key record exists but this deployment cannot open it.
 *
 * That happens when `SESSION_SECRET` was rotated and the old value was not kept
 * as `SESSION_SECRET_PREVIOUS`, or when the record was damaged. Nothing the
 * user can type fixes it, so the screen says what happened and stops instead of
 * offering a password field that would fail forever.
 */
export const VaultUnreadable: React.FC = () => (
    <Stack sx={cardSx}>
        <Stack direction="row" sx={{ gap: 1.5, alignItems: "flex-start" }}>
            <Box
                aria-hidden
                sx={(theme) => ({
                    ...iconSx(theme),
                    color: "critical.main",
                    backgroundColor: "rgba(220, 38, 38, 0.09)",
                })}
            >
                <HugeiconsIcon
                    icon={ShieldKeyIcon}
                    size={22}
                    strokeWidth={1.7}
                />
            </Box>
            <Stack sx={{ gap: 0.5, minWidth: 0 }}>
                <Typography sx={{ fontSize: 16, fontWeight: 700 }}>
                    {t("aw_vault_unreadable_title")}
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
                    {t("aw_vault_unreadable_body")}
                </Typography>
            </Stack>
        </Stack>
    </Stack>
);
