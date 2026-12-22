import ExportPage from "@/components/auth-workers/ExportPage";
import React, { useEffect, useState } from "react";

/**
 * Local screenshot harness for the export and backup screens.
 *
 * Renders the same `ExportPage` the app serves — it goes through the app's own
 * `_app`, so the theme, the merged i18n bundles and the layout are the real
 * ones — with synthetic state installed by `installExportDemo`: a signed-in
 * admin session, a config snapshot with every flag off, and an unlocked vault
 * of made-up codes whose secret is a placeholder.
 *
 * The export fixture is available in dedicated export or vault demo builds.
 */
const enabled =
    process.env.NEXT_PUBLIC_VAULT_DEMO === "1" ||
    process.env.NEXT_PUBLIC_EXPORT_DEMO === "1";

const DemoExportPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            // The demo fixtures are only in the bundle of this route.
            const { installExportDemo } =
                await import("@/components/auth-workers/export-demo");
            await installExportDemo();
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return ready ? <ExportPage /> : null;
};

export default DemoExportPage;
