import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import { LoginContents } from "ente-accounts/components/LoginContents";
import { customAPIHost } from "ente-base/origins";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useState } from "react";

/**
 * Binding an Ente account as a read-only data source.
 *
 * This is deliberately not the site entry. The site entry is the administrator
 * login at `/login`; signing in to Ente here only authorises reading that
 * account's Auth data, and it is reached from the welcome screen or from
 * `/auth` once the admin session exists. Upstream's login form is rendered
 * directly, not upstream's login page: that page brings a shell of its own,
 * and a second brand panel inside this one's content column leaves the form a
 * sliver wide. The shell around it adds the line that says the binding is
 * optional.
 */
const Page: React.FC = () => {
    const [host, setHost] = useState<string | undefined>(undefined);
    const router = useRouter();

    const refreshHost = useCallback(() => {
        void customAPIHost().then(setHost);
    }, []);

    useEffect(refreshHost, [refreshHost]);

    const onSignUp = useCallback(() => void router.push("/signup"), [router]);

    return (
        <RequireAdminSession>
            <EnteBindingShell>
                <LoginContents {...{ host, onSignUp }} />
            </EnteBindingShell>
        </RequireAdminSession>
    );
};

export default Page;
