import { getAdminSession } from "@/components/auth-workers/api";
import { homeRoute } from "@/components/auth-workers/navigation";
import { LoadingIndicator } from "ente-base/components/loaders";
import { useRouter } from "next/router";
import React, { useEffect } from "react";

/**
 * "/" is the way in, not a screen: it never renders before the Worker confirms a
 * session. A visitor without one is sent to the login screen, and a signed-in
 * one is sent to the home route in the navigation model, which is the code list
 * for every source. There is no stop between the two.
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
            await router.replace(signedIn ? homeRoute : "/login");
        };
        void route();
    }, [router]);

    return <LoadingIndicator />;
};

export default Page;
