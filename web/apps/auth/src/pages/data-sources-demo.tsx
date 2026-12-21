import DataSourcesPage from "@/components/auth-workers/DataSourcesPage";
import {
    setPendingPassword,
} from "@/services/auth-workers/vault/vault-session";
import React, { useEffect, useState } from "react";

/**
 * Screenshot harness for the data source screen.
 *
 * Same synthetic state as `vault-demo` — the harness module, the placeholder
 * secrets and the invented sources — so the list shows the vault row plus two
 * Ente rows with different storing modes, which is what the row-height and mode
 * evidence needs. Gated on `NEXT_PUBLIC_VAULT_DEMO=1`.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const LocaleHint: React.FC = () => {
    useEffect(() => {
        if (!enabled || typeof window == "undefined") return;
        const requested = new URLSearchParams(window.location.search).get(
            "locale",
        );
        if (requested) localStorage.setItem("locale", requested);
    }, []);
    return null;
};

const DemoDataSourcesPage: React.FC = () => {
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        void (async () => {
            const { installVaultDemo, demoVaultPassword } = await import(
                "@/components/auth-workers/vault-demo"
            );
            await installVaultDemo();
            // Unlock the same way the vault screen does — status, then the
            // hand-over password — so the page reads a real unlocked vault
            // instead of guessing at its own state.
            setPendingPassword(demoVaultPassword);
            const { prepareVault } = await import(
                "@/services/auth-workers/vault/ui-session"
            );
            await prepareVault();
            setReady(true);
        })();
    }, []);

    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return (
        <>
            <LocaleHint />
            {ready ? <DataSourcesPage /> : null}
        </>
    );
};

export default DemoDataSourcesPage;
