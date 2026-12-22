import CloudSyncPage from "@/components/auth-workers/CloudSyncPage";
import { startSession } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Screenshot harness for the cloud sync screen.
 *
 * The same synthetic state as the vault harness — a signed-in admin session
 * and an unlocked vault of made-up codes — plus the export fixture's source
 * readings installed by `installVaultDemo`, so the WebDAV target form, the two
 * actions and the source readings render without a real account. Gated on
 * `NEXT_PUBLIC_VAULT_DEMO=1`.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoCloudSyncPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installVaultDemo } =
                await import("@/components/auth-workers/vault-demo");
            await installVaultDemo();
            // The export fixture answers `/api/v1/config` and installs the
            // source readings the panel lists, so the diagnostics and the
            // gated-format flag render the way the app would with two sources.
            const { installExportDemo } =
                await import("@/components/auth-workers/export-demo");
            await installExportDemo();
            startSession();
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

    return ready ? <CloudSyncPage /> : null;
};

export default DemoCloudSyncPage;
