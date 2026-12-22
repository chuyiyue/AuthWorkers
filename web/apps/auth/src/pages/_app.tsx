import { authPageConfig } from "@/auth-page-config";
import { appBrandName } from "@/components/auth-workers/brand";
import { authWorkersResources } from "@/i18n";
import {
    getUiSettings,
    refreshUiSettings,
    saveUiSettings,
} from "@/services/auth-workers/vault/ui-session";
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
import { getLocaleInUse, setLocaleStore } from "ente-base/i18n";
import log from "ente-base/log";
import { logStartupBanner } from "ente-base/log-web";
import i18n, { t } from "i18next";
import type { AppProps } from "next/app";
import Head from "next/head";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useMemo, useState } from "react";

/**
 * The language lives in the vault (see `ui-settings.ts`), so `setupI18n` reads
 * and writes it through here: the vault decrypts its settings on unlock, and a
 * change is saved to the account, not to this browser.
 */
setLocaleStore({ read: () => getUiSettings().locale, write: () => undefined });

const enteAccountTitles: Record<string, string> = {
    "/change-password": "change_password",
    "/credentials": "enter_password",
    "/generate": "set_password",
    "/login-ente": "aw_login_title",
    "/passkeys/finish": "aw_ente_passkey_handoff_title",
    "/passkeys/recover": "aw_ente_passkey_option_recover_title",
    "/recover": "recover_account",
    "/signup": "sign_up",
    "/two-factor/recover": "aw_ente_passkey_option_recover_title",
    "/two-factor/setup": "two_factor_authentication",
    "/two-factor/verify": "two_factor_authentication",
    "/verify": "verification_code",
};

const pageTitles: Record<string, string> = {
    ...enteAccountTitles,
    "/data-sources": "aw_datasource_title",
    "/export": "aw_export_title",
    "/logout": "logout",
    "/settings": "settings",
};

const App: React.FC<AppProps> = ({ Component, pageProps }) => {
    useSetupLogs();

    const sharedStringsReady = useSetupI18n();
    const [extensionState, setExtensionState] = useState<
        "loading" | "ready" | "error"
    >(isExtension ? "loading" : "ready");
    const isChangingRoute = useIsRouteChangeInProgress();
    const { showMiniDialog, miniDialogProps } = useAttributedMiniDialog();

    useEffect(() => {
        logStartupBanner(savedLocalUser()?.id);
    }, []);

    // Our own strings live in this app, not in the shared Crowdin files, and they
    // are merged before anything is allowed to render instead of in an effect.
    // An effect runs after the commit that first renders a screen, so the first
    // screen would already have painted raw `aw_*` keys; merging here means the
    // readiness flag below is about the strings being present, not about them
    // being about to arrive.
    const [stringsMerged, setStringsMerged] = useState(false);
    useEffect(() => {
        if (!sharedStringsReady || stringsMerged) return;
        for (const [locale, resource] of Object.entries(authWorkersResources))
            i18n.addResourceBundle(
                locale,
                "translation",
                resource.translation,
                true,
                true,
            );
        setStringsMerged(true);
    }, [sharedStringsReady, stringsMerged]);

    const ready = sharedStringsReady && stringsMerged;

    const { events: routerEvents, pathname } = useRouter();

    /**
     * The language the user picked lives in the vault too, so a new browser
     * starts in their language instead of the browser's. It is read on every
     * route change: the vault unlocks on `/vault`, and this effect runs again
     * when that happens, applying the stored locale without a reload.
     */
    useEffect(() => {
        if (!ready) return;
        let current = true;
        void refreshUiSettings()
            .then(() => {
                const stored = getUiSettings().locale;
                if (!current || !stored || stored === i18n.resolvedLanguage)
                    return;
                return i18n.changeLanguage(stored).then(() => undefined);
            })
            .catch(() => undefined);
        return () => {
            current = false;
        };
    }, [ready, pathname]);

    // A language change is the one preference a screen cannot save for itself,
    // so it is written here, where the i18next instance is observable. Before
    // the vault is unlocked there is nowhere to write it and nothing to write
    // over: the picker is only reachable once the vault is open.
    useEffect(() => {
        if (!ready) return;
        const persist = (locale: string) => {
            const stored = getUiSettings();
            // The stored copy is already this language: nothing to write.
            if (stored.locale === locale) return;
            void saveUiSettings({ locale: getLocaleInUse() }).catch(
                () => undefined,
            );
        };
        i18n.on("languageChanged", persist);
        return () => i18n.off("languageChanged", persist);
    }, [ready]);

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

    const isEnteAccountPage = Object.hasOwn(enteAccountTitles, pathname);
    const title = ready ? t(pageTitles[pathname] ?? "aw_title") : "";

    return (
        <ThemeProvider theme={authTheme}>
            <CustomHead
                title={title}
                favicon={
                    isEnteAccountPage ? "/images/ente-favicon.png" : undefined
                }
                description={ready ? t("aw_app_description") : appBrandName}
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
                    {!ready || extensionState === "loading" ? (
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
