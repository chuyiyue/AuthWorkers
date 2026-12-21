import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack, Typography } from "@mui/material";
import { Button } from "ente-accounts/components/auth/Button";
import { ScreenHeader } from "ente-accounts/components/auth/ScreenHeader";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { enteFlowBackTarget } from "./navigation";
import { InfoHint } from "./primitives";

/**
 * The line above an Ente form that says what the binding is for: an optional
 * extra source, with the vault this deployment owns remaining the main store.
 */
export const EnteBindingNotice: React.FC = () => (
    <Stack
        direction="row"
        sx={{ gap: 1, alignItems: "center", alignSelf: "stretch" }}
    >
        <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
            <Typography
                component="p"
                sx={{
                    m: 0,
                    fontSize: 13,
                    fontWeight: 600,
                    lineHeight: "20px",
                    color: "text.muted",
                }}
            >
                {t("aw_ente_optional_title")}
            </Typography>
            <InfoHint text={t("aw_ente_optional_hint")} />
        </Stack>
        <BackToAdmin />
    </Stack>
);

const BackToAdmin: React.FC = () => {
    const router = useRouter();
    return (
        <FocusVisibleButton
            color="secondary"
            onClick={() => void router.push(enteFlowBackTarget)}
            sx={{
                ml: "auto",
                minWidth: 0,
                height: 32,
                px: 1,
                gap: 0.5,
                borderRadius: "10px",
                fontSize: 12,
                fontWeight: 600,
                color: "text.muted",
                backgroundColor: "transparent",
                "&:hover": { backgroundColor: "fill.faint" },
            }}
        >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={14} strokeWidth={2} />
            {t("aw_ente_back")}
        </FocusVisibleButton>
    );
};

/** Same frame as every other step, so the layout does not jump. */
const PasskeyUnavailableShell: React.FC<React.PropsWithChildren> = ({
    children,
}) => <Stack sx={{ gap: "24px", alignSelf: "stretch" }}>{children}</Stack>;

/**
 * Shown instead of upstream's passkey hand-off when Ente answers a sign-in
 * with a passkey challenge.
 *
 * The hand-off leaves for Ente Accounts and expects to be called back on this
 * origin; Ente's production callback allow-list does not include this
 * deployment, so the round trip cannot complete. Rather than sending the user
 * into a dead end, the sign-in stops here and says why.
 */
export const EntePasskeyUnavailable: React.FC = () => {
    const router = useRouter();
    return (
        <PasskeyUnavailableShell>
            <Stack direction="row" sx={{ gap: 1, alignItems: "flex-start" }}>
                <ScreenHeader
                    title={t("aw_ente_passkey_title")}
                    subtitle={t("aw_ente_passkey_reason")}
                />
                <InfoHint text={t("aw_ente_passkey_body")} />
            </Stack>
            <Button
                fullWidth
                onClick={() => void router.push(enteFlowBackTarget)}
            >
                {t("aw_ente_back")}
            </Button>
        </PasskeyUnavailableShell>
    );
};
