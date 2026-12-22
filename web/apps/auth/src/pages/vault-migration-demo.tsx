import VaultPage from "@/components/auth-workers/VaultPage";
import { startSession } from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Local screenshot harness for the one-time migration.
 *
 * The vault behind it was created before the vault password was removed: its
 * key is sealed under an old password and there is no key record, so the page
 * asks for that password exactly once. The password is a placeholder and the
 * whole exchange is answered inside this page.
 *
 * `?wrong=1` submits the wrong password first, for the "it costs nothing to get
 * it wrong" capture; the second submit uses the right one.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1`, which only the screenshot run sets.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoMigrationPage: React.FC = () => {
    const [ready, setReady] = useState(false);
    const [password, setPassword] = useState("");

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installLegacyVaultDemo } =
                await import("@/components/auth-workers/vault-demo");
            const { legacyPassword } = await installLegacyVaultDemo();
            startSession();
            setPassword(legacyPassword);
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;
    if (!ready) return null;

    return (
        <>
            {/* The real page; the field is filled by the capture script with a
                synthetic value, never by the harness guessing a real one. */}
            <span hidden data-demo-password={password} />
            <VaultPage />
        </>
    );
};

export default DemoMigrationPage;
