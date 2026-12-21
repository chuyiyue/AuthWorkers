import SettingsPage from "@/components/auth-workers/SettingsPage";
import { setPendingPassword } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Screenshot harness for the settings screen: the real component against the
 * synthetic vault, so the capture shows the deployed layout instead of the
 * login gate. Gated on `NEXT_PUBLIC_VAULT_DEMO=1`.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoSettingsPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installVaultDemo, demoVaultPassword } = await import(
                "@/components/auth-workers/vault-demo"
            );
            await installVaultDemo();
            setPendingPassword(demoVaultPassword);
            const { prepareVault } = await import(
                "@/services/auth-workers/vault/ui-session"
            );
            await prepareVault();
            if (typeof window != "undefined") {
                const requested = new URLSearchParams(
                    window.location.search,
                ).get("locale");
                if (requested) localStorage.setItem("locale", requested);
            }
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return ready ? <SettingsPage /> : null;
};

export default DemoSettingsPage;
