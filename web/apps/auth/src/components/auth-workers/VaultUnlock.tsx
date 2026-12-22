import {
    migrateVault,
    type MigrationFailure,
} from "@/services/auth-workers/vault/ui-session";
import { Stack, TextField } from "@mui/material";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useState } from "react";
import { cardSx } from "./design";
import { AppButton, Card, SectionHeader } from "./ui";
import { VaultRebuildActions } from "./VaultRebuild";

/**
 * The states between signing in and the codes.
 *
 * There is no "create a vault" screen: the deployment has one vault, and the
 * first visit initializes it silently (`ensureVaultReady`). What remains:
 *
 * - `VaultMigration` — the vault was created before the vault password was
 *   removed and its key is still sealed under the password of that time. It
 *   asks for that one password, once, and then never again.
 * - `VaultPrepareFailed` — the automatic first-run initialization could not
 *   finish. It offers a retry, not a creation form.
 * - `VaultUnreadable` — the key record is there but this deployment's secret no
 *   longer opens it, which no input can fix.
 */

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
 * The automatic first run could not finish.
 *
 * There is no form here on purpose: the deployment initializes its one vault by
 * itself, and a failure is a network or server state, so the only action is to
 * try the same thing again.
 */
export const VaultPrepareFailed: React.FC<{ onRetry: () => void }> = ({
    onRetry,
}) => (
    <Card>
        <Stack sx={{ gap: 1.5 }}>
            <SectionHeader
                title={t("aw_vault_prepare_failed_title")}
                description={t("aw_vault_prepare_failed_body")}
            />
            <VaultRebuildActions onRetry={onRetry} />
        </Stack>
    </Card>
);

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
            sx={(theme) => ({
                ...cardSx(theme),
                gap: 1.5,
                maxWidth: 440,
                width: "100%",
                mx: "auto",
            })}
        >
            <SectionHeader
                title={t("aw_vault_migrate_title")}
                description={t("aw_vault_migrate_body")}
                hint={t("aw_vault_migrate_hint")}
            />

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
                helperText={failure ? migrationFailureText(failure) : undefined}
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

            <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                <AppButton
                    label={t("aw_vault_migrate_submit")}
                    tone="primary"
                    busy={busy}
                    disabled={!password}
                    onClick={() => void submit()}
                />
            </Stack>
            <VaultRebuildActions />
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
    <Card>
        <Stack sx={{ gap: 1.5 }}>
            <SectionHeader
                title={t("aw_vault_unreadable_title")}
                description={t("aw_vault_unreadable_body")}
            />
            <VaultRebuildActions />
        </Stack>
    </Card>
);
