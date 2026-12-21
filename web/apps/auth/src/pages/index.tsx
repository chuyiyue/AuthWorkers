import { getAdminSession } from "@/components/auth-workers/api";
import { LoadingIndicator } from "ente-base/components/loaders";
import { useRouter } from "next/router";
import React, { useEffect } from "react";

/**
 * "/" is the vault. It never renders before the Worker confirms a session: a
 * visitor without one is sent to the login screen, and a signed-in one lands
 * straight on the codes rather than on a welcome page with entries to choose
 * between. The vault is the product; everything else is a setting.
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
            await router.replace(signedIn ? "/vault" : "/login");
        };
        void route();
    }, [router]);

    return <LoadingIndicator />;
};

export default Page;
