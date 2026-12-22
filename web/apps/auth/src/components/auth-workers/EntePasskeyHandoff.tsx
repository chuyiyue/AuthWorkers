import { passkeyPollingVerifyURL } from "@/services/auth-workers/ente-passkey-handoff";
import { Copy01Icon, LinkSquare02Icon } from "@hugeicons/core-free-icons";
import { CircularProgress, Stack, Typography } from "@mui/material";
import { AppButton } from "./ui";
import { ScreenHeader } from "ente-accounts/components/auth/ScreenHeader";
import type { VerifyingPasskeyPresentationProps } from "ente-accounts/components/LoginComponents";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AuthShell } from "../AuthShell";
import { EnteBindingNotice } from "./EnteBindingParts";

/**
 * Passkey second factor for a deployment Ente Accounts cannot call back to.
 *
 * Instead of the dead end this screen used to be, it drives the same polling
 * branch the official web extension uses: the WebAuthn assertion happens on the
 * Ente Accounts origin, and the sealed sign-in result is read back here through
 * the shared prelogin client. `openPasskeyVerificationURL` already stored the
 * in-flight session id, and its `checkPasskeyVerificationStatus` returns it once
 * Accounts verified it, which is what `onCheckStatus` consumes below.
 */

/** How often to ask Accounts for the result while the tab is away. */
const pollIntervalMs = 3000;
/** Stop the timer after this many polls; the button stays available. */
const maxAutomaticPolls = 20;

type ActionFeedback = "idle" | "opened" | "copied" | "copy-failed";

export const EntePasskeyHandoff: React.FC<
    VerifyingPasskeyPresentationProps
> = ({
    verificationStatus,
    isChecking,
    onRetry,
    onCheckStatus,
    onRecover,
    onChangeEmail,
    returnURL,
    passkeySessionID,
    accountsURL,
    opens,
    onPasskeySessionExpired,
}) => {
    const target = accountsURL
        ? passkeyPollingVerifyURL({ accountsURL, passkeySessionID })
        : undefined;
    const [feedback, setFeedback] = useState<ActionFeedback>("idle");
    const [autoPolls, setAutoPolls] = useState(0);
    const opened = useRef(false);

    // One opening per page load. The page that verified the email code has
    // already sent the browser here and passes `opens`, so this screen only
    // reads the result back; without it (a reload) the reopen opens the tab.
    const openAccounts = useCallback(() => {
        if (!target) return;
        opened.current = true;
        setFeedback("opened");
        if (opens) opens(target);
        else onRetry();
    }, [onRetry, opens, target]);

    useEffect(() => {
        if (!target || opened.current) return;
        openAccounts();
    }, [openAccounts, target]);

    useEffect(() => {
        if (verificationStatus !== "waiting" || !opened.current) return;
        if (autoPolls >= maxAutomaticPolls) return;
        const timer = setTimeout(() => {
            setAutoPolls((count) => count + 1);
            onCheckStatus();
        }, pollIntervalMs);
        return () => clearTimeout(timer);
    }, [autoPolls, onCheckStatus, verificationStatus]);

    useEffect(() => {
        if (verificationStatus === "checking") return;
        setFeedback((current) => (current === "opened" ? "idle" : current));
    }, [verificationStatus]);

    const copyLink = useCallback(async () => {
        // Prefer the polling URL; before it is known, the callback the
        // redirect hand-off would have used is what the user needs to see.
        if (!target) return;
        try {
            await navigator.clipboard.writeText(target);
            setFeedback("copied");
        } catch (e) {
            log.error("Could not copy the passkey verification link", e);
            setFeedback("copy-failed");
        }
    }, [target]);

    const stalled = verificationStatus === "pending";

    return (
        <AuthShell brand="ente" contentWidth={420}>
            <EnteBindingNotice />
            <Stack sx={{ gap: "20px", alignSelf: "stretch" }}>
                <Stack
                    direction="row"
                    sx={{ gap: 1, alignItems: "flex-start" }}
                >
                    <ScreenHeader title={t("aw_ente_passkey_handoff_title")} />
                </Stack>

                <StatusCard stalled={stalled}>
                    {verificationStatus === "checking" ? (
                        <CircularProgress
                            size={18}
                            sx={{ flexShrink: 0, color: "primary.main" }}
                        />
                    ) : null}
                    <Stack sx={{ gap: "2px" }}>
                        <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
                            {verificationStatus === "checking"
                                ? t("aw_ente_passkey_status_checking")
                                : stalled
                                  ? t("aw_ente_passkey_status_pending")
                                  : t("aw_ente_passkey_status_waiting")}
                        </Typography>
                    </Stack>
                </StatusCard>

                <Stack sx={{ gap: "8px" }}>
                    <AppButton
                        fullWidth
                        tone="primary"
                        label={t("aw_ente_passkey_check")}
                        onClick={onCheckStatus}
                        busy={isChecking}
                    />
                    <AppButton
                        fullWidth
                        label={t("aw_ente_passkey_reopen")}
                        onClick={openAccounts}
                        disabled={!target || isChecking}
                    />
                    <FeedbackLine feedback={feedback} />
                </Stack>

                <Stack sx={{ gap: "8px" }}>
                    <Typography
                        sx={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: "text.muted",
                        }}
                    >
                        {t("aw_ente_passkey_alternatives")}
                    </Typography>
                    <Stack direction="row" sx={{ gap: "8px" }}>
                        <AppButton
                            label={t("aw_ente_passkey_recovery")}
                            startIcon={LinkSquare02Icon}
                            onClick={onRecover}
                            disabled={isChecking}
                        />
                        <AppButton
                            label={t("aw_ente_passkey_copy_link")}
                            startIcon={Copy01Icon}
                            onClick={() => void copyLink()}
                            disabled={!target}
                        />
                    </Stack>
                </Stack>

                <Stack direction="row" sx={{ gap: "16px" }}>
                    <AppButton
                        size="bar"
                        onClick={onChangeEmail}
                        disabled={isChecking}
                        sx={{ minWidth: 0, px: 1 }}
                        label={t("aw_ente_passkey_change_email")}
                    />
                    <AppButton
                        size="bar"
                        onClick={onPasskeySessionExpired}
                        disabled={isChecking}
                        sx={{ ml: "auto", minWidth: 0, px: 1 }}
                        label={t("aw_ente_passkey_expired")}
                    />
                </Stack>
            </Stack>
            {target ? null : (
                <Stack sx={{ gap: "2px" }}>
                    <Typography sx={{ fontSize: 12, color: "text.muted" }}>
                        {t("aw_ente_passkey_no_accounts_url")}
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: 12,
                            color: "text.faint",
                            wordBreak: "break-all",
                        }}
                    >
                        {returnURL}
                    </Typography>
                </Stack>
            )}
        </AuthShell>
    );
};

const StatusCard: React.FC<React.PropsWithChildren<{ stalled: boolean }>> = ({
    children,
    stalled,
}) => (
    <Stack
        direction="row"
        sx={(theme) => ({
            gap: "12px",
            alignItems: "center",
            p: "16px",
            borderRadius: "20px",
            backgroundColor: stalled ? "rgba(255, 149, 0, 0.10)" : "#f5f5f5",
            ...theme.applyStyles("dark", {
                backgroundColor: stalled
                    ? "rgba(255, 149, 0, 0.14)"
                    : "#212121",
            }),
        })}
    >
        {children}
    </Stack>
);

const FeedbackLine: React.FC<{ feedback: ActionFeedback }> = ({ feedback }) => {
    if (feedback === "idle") return null;
    const message =
        feedback === "copied"
            ? t("aw_ente_passkey_copied")
            : feedback === "copy-failed"
              ? t("aw_ente_passkey_copy_failed")
              : t("aw_ente_passkey_opened");
    return (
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
            {message}
        </Typography>
    );
};
