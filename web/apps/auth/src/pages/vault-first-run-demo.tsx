import VaultPage from "@/components/auth-workers/VaultPage";
import { startSession } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Local screenshot harness for a signed-in account with no vault yet.
 *
 * This is the only state in which the app offers to create a vault: the status
 * says `initialized: false`, so the code list shows one button and no password
 * field. The vault it creates on the click is synthetic and never leaves the
 * page.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1`, which only the screenshot run sets.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoEmptyVaultPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installEmptyVaultDemo } =
                await import("@/components/auth-workers/vault-demo");
            await installEmptyVaultDemo();
            startSession();
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return ready ? <VaultPage /> : null;
};

export default DemoEmptyVaultPage;
