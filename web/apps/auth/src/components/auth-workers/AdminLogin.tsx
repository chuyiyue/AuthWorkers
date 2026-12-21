import { setPendingPassword } from "@/services/auth-workers/vault/vault-session";
import { Box, Stack, Typography } from "@mui/material";
import { Button } from "ente-accounts/components/auth/Button";
import { Form } from "ente-accounts/components/auth/Form";
import { FormFields } from "ente-accounts/components/auth/FormFields";
import { ScreenHeader } from "ente-accounts/components/auth/ScreenHeader";
import { TextField } from "ente-accounts/components/auth/TextField";
import { CustomHead } from "ente-base/components/Head";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useState } from "react";
import { AuthShell } from "../AuthShell";
import { APIError, loginAdmin } from "./api";
import { BrandLogo } from "./BrandLogo";
import { appBrandName, appVersion, sourceRepoURL } from "./brand";
import { Notice } from "./primitives";

type Failure = "invalid" | "throttled" | "network" | "unknown";

const failureFor = (e: unknown): Failure => {
    if (e instanceof APIError) {
        if (e.status == 429) return "throttled";
        if (e.status == 401 || e.status == 403) return "invalid";
        if (e.status == 400) return "invalid";
        return "unknown";
    }
    return "network";
};

const failureMessage = (failure: Failure) => {
    switch (failure) {
        case "invalid":
            return t("aw_login_invalid");
        case "throttled":
            return t("aw_login_throttled");
        case "network":
            return t("aw_login_network");
        default:
            return t("generic_error_retry");
    }
};

/**
 * Entry screen of this deployment. One administrator account, no Ente account
 * and no sign-up: the only way in is the username and password the operator
 * configured on the Worker.
 *
 * The password lives in component state for the duration of the request. It is
 * not put in the URL, not persisted, and not logged.
 */
export const AdminLoginScreen: React.FC = () => {
    const router = useRouter();
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [failure, setFailure] = useState<Failure>();

    const canSubmit = !!username.trim() && !!password && !isSubmitting;

    const submit = useCallback(async () => {
        if (!canSubmit) return;
        setIsSubmitting(true);
        setFailure(undefined);
        try {
            await loginAdmin(username.trim(), password);
            // The vault is derived from this same password, so the next screen
            // can unlock without asking for it a second time. The handover is
            // memory-only and is consumed by the vault session module.
            setPendingPassword(password);
            // Drop the password as soon as it is no longer needed.
            setPassword("");
            await router.replace("/vault");
        } catch (e) {
            log.error(`Admin login failed: ${failureFor(e)}`);
            setFailure(failureFor(e));
        } finally {
            setIsSubmitting(false);
        }
    }, [canSubmit, username, password, router]);

    return (
        <AuthShell>
            <CustomHead
                title={`${t("aw_login_title")} | ${appBrandName}`}
                description={t("aw_app_description")}
            />
            <Form
                onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                }}
            >
                <ScreenHeader
                    title={t("aw_login_title")}
                    subtitle={t("aw_login_subtitle")}
                />
                {/* The sign-in panel carries the project logo at the same size
                    the top bar uses, with the squircle base the rest of the app
                    now draws, so the first screen and the app look related. */}
                <Stack
                    direction="row"
                    sx={{ alignItems: "center", gap: 1.25, mb: 0.5 }}
                >
                    <BrandLogo size={34} alt={appBrandName} lightVariant="light" />
                    <Typography
                        component="span"
                        sx={{ fontSize: 15, fontWeight: 700 }}
                    >
                        {appBrandName}
                    </Typography>
                </Stack>
                {failure && <Notice>{failureMessage(failure)}</Notice>}
                <FormFields>
                    <TextField
                        label={t("aw_username")}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        autoComplete="username"
                        autoFocus
                        required
                        disabled={isSubmitting}
                        ariaLabel={t("aw_username")}
                    />
                    <TextField
                        label={t("password")}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        type="password"
                        autoComplete="current-password"
                        showPasswordToggle
                        required
                        disabled={isSubmitting}
                        ariaLabel={t("password")}
                    />
                </FormFields>
                <Stack sx={{ gap: 1.5 }}>
                    <Button
                        type="submit"
                        fullWidth
                        loading={isSubmitting}
                        loadingMessage={t("aw_login_signing_in")}
                        disabled={!canSubmit}
                    >
                        {t("aw_login_submit")}
                    </Button>
                    <Box sx={{ textAlign: "center" }}>
                        <Typography
                            component="p"
                            sx={{
                                m: 0,
                                fontSize: 12,
                                fontWeight: 500,
                                lineHeight: "18px",
                                color: "text.faint",
                            }}
                        >
                            {t("aw_login_no_ente_hint")}
                        </Typography>
                    </Box>
                </Stack>
            </Form>
            <LoginFooter />
        </AuthShell>
    );
};

const LoginFooter: React.FC = () => (
    <Stack
        component="footer"
        sx={{ mt: "auto", pt: 3, gap: 0.5, textAlign: "center" }}
    >
        <Typography sx={{ fontSize: 12, fontWeight: 500, color: "text.faint" }}>
            {`${appBrandName} ${appVersion}`}
        </Typography>
        <Typography sx={{ fontSize: 12, fontWeight: 500, color: "text.faint" }}>
            {t("aw_login_independent_notice")}
        </Typography>
        <Box
            component="a"
            href={sourceRepoURL}
            target="_blank"
            rel="noreferrer noopener"
            sx={(theme) => ({
                fontSize: 12,
                fontWeight: 600,
                color: "text.muted",
                textDecoration: "underline",
                textUnderlineOffset: "2px",
                ...theme.applyStyles("dark", { color: "text.faint" }),
            })}
        >
            {t("aw_source_code")}
        </Box>
    </Stack>
);
