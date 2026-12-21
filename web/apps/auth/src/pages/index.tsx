import { getAdminSession } from "@/components/auth-workers/api";
import { LoadingIndicator } from "ente-base/components/loaders";
import { useRouter } from "next/router";
import React, { useEffect } from "react";

/**
 * "/" is the signed-in code grid. It never renders before the Worker confirms a
 * session: a visitor without one is sent to the login screen, where the only
 * way in is the administrator account.
 */
const Page: React.FC = () => {
    const router = useRouter();

    useEffect(() => {
        const route = async () => {
            let signedIn = false;
            try {
                signedIn = !!(await getAdminSession());
            } catch {
                // Treat an unreachable API as signed out; the login screen
                // reports the failure when the form is submitted.
            }
            await router.replace(signedIn ? "/auth" : "/login");
        };
        void route();
    }, [router]);

    return <LoadingIndicator />;
};

export default Page;
