import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import LoginPage from "ente-accounts/pages/login";
import React from "react";

/**
 * Binding an Ente account as a read-only data source.
 *
 * This is deliberately not the site entry. The site entry is the administrator
 * login at `/login`; signing in to Ente here only authorises reading that
 * account's Auth data, and it is reached from the welcome screen or from
 * `/auth` once the admin session exists. Upstream's login form is reused as-is
 * so the connection flow, error handling and copy stay upstream's; the shell
 * around it adds the line that says the binding is optional.
 */
const Page: React.FC = () => (
    <RequireAdminSession>
        <EnteBindingShell contentWidth={420}>
            <LoginPage />
        </EnteBindingShell>
    </RequireAdminSession>
);

export default Page;
