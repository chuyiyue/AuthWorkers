import { enteAuthWebURL } from "@/components/auth-workers/ente-label";
import {
    ArrowLeft01Icon,
    Copy01Icon,
    LinkSquare02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack, Typography } from "@mui/material";
import { Button } from "ente-accounts/components/auth/Button";
import { ScreenHeader } from "ente-accounts/components/auth/ScreenHeader";
import type { VerifyingPasskeyPresentationProps } from "ente-accounts/components/LoginComponents";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useState } from "react";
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
 * Shown when Ente answers a sign-in with a passkey challenge and the polling
 * hand-off is not in use.
 *
 * The redirect form of the hand-off leaves for Ente Accounts and expects to be
 * called back on this origin, which Ente's production callback allow-list
 * refuses. This screen never sends anyone into that round trip: it names the two
 * routes that do work (recovery key on Ente Accounts, or the passkey screen of
 * the official web client) and offers the Ente Auth settings link, so the next
 * step is a click rather than a dead end.
 */
export const EntePasskeyUnavailable: React.FC<
    Partial<VerifyingPasskeyPresentationProps>
> = ({ email, onRecover, onChangeEmail }) => {
    const router = useRouter();
    const [feedback, setFeedback] = useState<
        "idle" | "opened" | "copied" | "copy-failed"
    >("idle");

    const copyLink = async (link: string) => {
        try {
            await navigator.clipboard.writeText(link);
            setFeedback("copied");
        } catch {
            setFeedback("copy-failed");
        }
    };

    return (
        <PasskeyUnavailableShell>
            <Stack sx={{ gap: "20px", alignSelf: "stretch" }}>
                <Stack
                    direction="row"
                    sx={{ gap: 1, alignItems: "flex-start" }}
                >
                    <ScreenHeader
                        title={t("aw_ente_passkey_title")}
                        subtitle={
                            email
                                ? t("aw_ente_passkey_for", { email })
                                : t("aw_ente_passkey_reason")
                        }
                    />
                    <InfoHint text={t("aw_ente_passkey_body")} />
                </Stack>

                <Stack sx={{ gap: "8px" }}>
                    <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                        {t("aw_ente_passkey_option_recover_title")}
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: "text.muted" }}>
                        {t("aw_ente_passkey_option_recover_body")}
                    </Typography>
                    <Button
                        fullWidth
                        variant="secondary"
                        onClick={() => onRecover?.()}
                    >
                        {t("aw_ente_passkey_option_recover_action")}
                    </Button>
                </Stack>

                <Stack sx={{ gap: "8px" }}>
                    <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                        {t("aw_ente_passkey_option_web_title")}
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: "text.muted" }}>
                        {t("aw_ente_passkey_option_web_body")}
                    </Typography>
                    <FocusVisibleButton
                        color="secondary"
                        onClick={() => {
                            setFeedback("opened");
                            window.open(
                                enteAuthWebURL,
                                "_blank",
                                "noopener,noreferrer",
                            );
                        }}
                        sx={{ gap: 0.5 }}
                    >
                        <HugeiconsIcon
                            icon={LinkSquare02Icon}
                            size={14}
                            strokeWidth={2}
                        />
                        {t("aw_ente_passkey_option_web_action")}
                    </FocusVisibleButton>
                    <FocusVisibleButton
                        color="secondary"
                        onClick={() => void copyLink(enteAuthWebURL)}
                        sx={{ gap: 0.5 }}
                    >
                        <HugeiconsIcon
                            icon={Copy01Icon}
                            size={14}
                            strokeWidth={2}
                        />
                        {t("aw_ente_passkey_copy_link")}
                    </FocusVisibleButton>
                    {feedback === "idle" ? null : (
                        <Typography
                            role="status"
                            sx={{
                                fontSize: 12,
                                color:
                                    feedback === "copy-failed"
                                        ? "warning.main"
                                        : "success.main",
                            }}
                        >
                            {feedback === "copied"
                                ? t("aw_ente_passkey_copied")
                                : feedback === "copy-failed"
                                  ? t("aw_ente_passkey_copy_failed")
                                  : t("aw_ente_passkey_opened")}
                        </Typography>
                    )}
                </Stack>

                <Button
                    fullWidth
                    onClick={() =>
                        onChangeEmail
                            ? onChangeEmail()
                            : void router.push("/welcome")
                    }
                >
                    {t("aw_ente_passkey_other_account")}
                </Button>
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
