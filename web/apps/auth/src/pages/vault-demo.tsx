import VaultPage from "@/components/auth-workers/VaultPage";
import type { CardLayout } from "@/services/auth-workers/vault/ui-settings";
import { startSession } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Local screenshot harness for the vault screens.
 *
 * Renders the real `VaultPage` through the app's own `_app`, so the theme, the
 * merged i18n bundles and the layout are the deployed ones, with synthetic
 * state installed by `installVaultDemo`: a signed-in admin session and an
 * encrypted vault of made-up codes whose secrets are placeholders.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1`, which only the screenshot run sets, so a
 * deployed build renders one line instead and cannot be talked into a signed-in
 * vault by opening a URL.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

/**
 * `?layout=grid|large|list` seeds the harness account's settings record with
 * that layout, so one capture per layout opens the real screen already in it.
 * An unknown value is ignored and the account keeps `grid`.
 */
const layoutFromQuery = (): CardLayout => {
    const value = new URLSearchParams(window.location.search).get("layout");
    return value == "large" || value == "list" ? value : "grid";
};

const DemoVaultPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installVaultDemo } =
                await import("@/components/auth-workers/vault-demo");
            await installVaultDemo(
                layoutFromQuery(),
                new URLSearchParams(window.location.search).has("empty"),
            );
            // The same path a signed-in visitor takes; the key is synthetic.
            startSession();
            // The screens read their language from the vault's settings record,
            // so it has to be unlocked (and its preferences applied) before the
            // first screen renders — the real app's order, arrived at the same
            // way: unlock, then read the account's preferences.
            const { getUiSettings, prepareVault } =
                await import("@/services/auth-workers/vault/ui-session");
            await prepareVault();
            const locale = getUiSettings().locale;
            if (locale) {
                const i18n = (await import("i18next")).default;
                if (i18n.resolvedLanguage != locale)
                    await i18n.changeLanguage(locale);
            }
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return ready ? <VaultPage /> : null;
};

export default DemoVaultPage;
