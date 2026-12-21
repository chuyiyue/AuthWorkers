import { authPageConfig } from "@/auth-page-config";
import { appBrandName } from "@/components/auth-workers/brand";
import { authWorkersResources } from "@/i18n";
import {
    initializeExtensionStorage,
    isExtensionLogoutPending,
} from "@/services/extension";
import { authLogout } from "@/services/logout";
import "@fontsource-variable/inter";
import "@fontsource-variable/outfit";
import { Button, CssBaseline, Stack } from "@mui/material";
import { ThemeProvider } from "@mui/material/styles";
import { AuthPageProvider } from "ente-accounts/components/auth/AuthPageProvider";
import { savedLocalUser } from "ente-accounts/services/accounts-db";
import { isExtension } from "ente-base/app";
import { CustomHead } from "ente-base/components/Head";
import {
    LoadingIndicator,
    TranslucentLoadingOverlay,
} from "ente-base/components/loaders";
import { AttributedMiniDialog } from "ente-base/components/MiniDialog";
import { useAttributedMiniDialog } from "ente-base/components/utils/dialog";
import {
    useIsRouteChangeInProgress,
    useSetupI18n,
    useSetupLogs,
} from "ente-base/components/utils/hooks-app";
import { authTheme } from "ente-base/components/utils/theme";
import { BaseContext, deriveBaseContext } from "ente-base/context";
import log from "ente-base/log";
import { logStartupBanner } from "ente-base/log-web";
import i18n, { t } from "i18next";
import type { AppProps } from "next/app";
import Head from "next/head";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useMemo, useState } from "react";

const enteAccountRoutes = new Set([
    "/change-password",
    "/credentials",
    "/generate",
    "/login-ente",
    "/passkeys/finish",
    "/passkeys/recover",
    "/recover",
    "/signup",
    "/two-factor/recover",
    "/two-factor/setup",
    "/two-factor/verify",
    "/verify",
]);

const App: React.FC<AppProps> = ({ Component, pageProps }) => {
    useSetupLogs();

    const isI18nReady = useSetupI18n();
    const [extensionState, setExtensionState] = useState<
        "loading" | "ready" | "error"
    >(isExtension ? "loading" : "ready");
    const isChangingRoute = useIsRouteChangeInProgress();
    const { showMiniDialog, miniDialogProps } = useAttributedMiniDialog();

    useEffect(() => {
        logStartupBanner(savedLocalUser()?.id);
    }, []);

    // Our own strings live in this app, not in the shared Crowdin files. Merge
    // them before the first render so no screen flashes an English fallback.
    useEffect(() => {
        if (!isI18nReady) return;
        for (const [locale, resource] of Object.entries(authWorkersResources))
            i18n.addResourceBundle(
                locale,
                "translation",
                resource.translation,
                true,
                true,
            );
    }, [isI18nReady]);

    const { events: routerEvents, pathname } = useRouter();

    useEffect(() => {
        if (!isExtension) return;
        const handleExtensionRouteChange = (url: string) => {
            const { pathname, search, hash } = new URL(
                url,
                window.location.href,
            );
            const route = pathname.replace(/\/$/, "");
            if (route.endsWith(".html")) return;
            const file = `${route || "/index"}.html`;
            window.history.replaceState(
                window.history.state,
                "",
                file + search + hash,
            );
        };
        routerEvents.on("routeChangeComplete", handleExtensionRouteChange);
        return () =>
            routerEvents.off("routeChangeComplete", handleExtensionRouteChange);
    }, [routerEvents]);

    const handleExtensionError = useCallback((error: unknown) => {
        log.error("Failed to clear the extension session", error);
        setExtensionState("error");
    }, []);

    const logout = useCallback(() => {
        if (!isExtension) return void authLogout();
        setExtensionState("loading");
        void authLogout().catch(handleExtensionError);
    }, [handleExtensionError]);

    const baseContext = useMemo(
        () => deriveBaseContext({ logout, showMiniDialog }),
        [logout, showMiniDialog],
    );

    useEffect(() => {
        if (!isExtension) return;
        void initializeExtensionStorage()
            .then(isExtensionLogoutPending)
            .then(async (pending) => {
                if (pending) await authLogout();
                else setExtensionState("ready");
            })
            .catch(handleExtensionError);
    }, [handleExtensionError]);

    const isEnteAccountPage = enteAccountRoutes.has(pathname);
    const title = isI18nReady ? t("aw_title") : appBrandName;

    return (
        <ThemeProvider theme={authTheme}>
            <CustomHead
                title={title}
                favicon={
                    isEnteAccountPage ? "/images/ente-favicon.png" : undefined
                }
                description={
                    isI18nReady ? t("aw_app_description") : appBrandName
                }
            />
            <Head>
                {!isEnteAccountPage && (
                    <link rel="icon" href="/favicon.ico" sizes="any" />
                )}
                <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
                {!isExtension && (
                    <link rel="manifest" href="/manifest.webmanifest" />
                )}
            </Head>
            <CssBaseline enableColorScheme />
            <AttributedMiniDialog {...miniDialogProps} appearance="centered" />

            <BaseContext value={baseContext}>
                <AuthPageProvider value={authPageConfig}>
                    {!isI18nReady || extensionState === "loading" ? (
                        <LoadingIndicator />
                    ) : extensionState === "error" ? (
                        <Stack
                            role="alert"
                            sx={{ p: 3, gap: 2, alignItems: "center" }}
                        >
                            {t("generic_error_retry")}
                            <Button
                                variant="contained"
                                onClick={() => window.location.reload()}
                            >
                                {t("retry")}
                            </Button>
                        </Stack>
                    ) : (
                        <>
                            {isChangingRoute && <TranslucentLoadingOverlay />}
                            <Component {...pageProps} />
                        </>
                    )}
                </AuthPageProvider>
            </BaseContext>
        </ThemeProvider>
    );
};

export default App;
