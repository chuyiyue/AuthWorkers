import OnboardingPage from "@/components/auth-workers/OnboardingPage";
import { startSession } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Local screenshot harness for the guide at `/welcome?guide=1`.
 *
 * The guide is the screen an old link (and the settings page's last row) lands
 * on. It has to offer to *open* a vault that exists, so this capture is the
 * check that it no longer says "create" when there is one.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1`, which only the screenshot run sets.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoGuidePage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installVaultDemo } =
                await import("@/components/auth-workers/vault-demo");
            await installVaultDemo();
            startSession();
            const { prepareVault } =
                await import("@/services/auth-workers/vault/ui-session");
            await prepareVault();
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return ready ? <OnboardingPage /> : null;
};

export default DemoGuidePage;
