import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import { LoginContents } from "ente-accounts/components/LoginContents";
import React, { useEffect, useState } from "react";

/**
 * Screenshot harness for the Ente binding step.
 *
 * `/login-ente` sits behind `RequireAdminSession` and asks the Worker which API
 * host to talk to before it draws upstream's form; a static export has neither
 * a Worker nor a started vault, so the real page shows only a loader. This page
 * renders the same two pieces the real page renders — `EnteBindingShell` and
 * upstream's `LoginContents` — over the harness session, which is what the
 * capture needs: the shell must still show Ente's own mark and the `ente` name
 * even though every other screen in this app is branded `auth`.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1`, like the other harness pages.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoEnteLoginPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installVaultDemo } =
                await import("@/components/auth-workers/vault-demo");
            await installVaultDemo();
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return ready ? (
        <EnteBindingShell>
            <LoginContents host={undefined} onSignUp={() => {}} />
        </EnteBindingShell>
    ) : null;
};

export default DemoEnteLoginPage;
