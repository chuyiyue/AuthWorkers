import DataSourcesPage from "@/components/auth-workers/DataSourcesPage";
import { startSession } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Screenshot and fixture harness for the data source recovery screens.
 *
 * Every value is synthetic and local to the tab; the harness installs a fake
 * Worker over `fetch` backed by `sessionStorage` so a reload keeps the same
 * synthetic KV. Gated on `NEXT_PUBLIC_VAULT_DEMO=1` so a deployed build only
 * renders the plain notice.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoDataSourceRecoveryPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installDatasourceRecoveryDemo } =
                await import("@/components/auth-workers/datasource-recovery-demo");
            await installDatasourceRecoveryDemo();
            startSession();
            const params = new URLSearchParams(window.location.search);
            const loc = params.get("lang") ?? "zh-CN";
            const i18n = (await import("i18next")).default;
            if (i18n.resolvedLanguage != loc) await i18n.changeLanguage(loc);
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return ready ? <DataSourcesPage /> : null;
};

export default DemoDataSourceRecoveryPage;
