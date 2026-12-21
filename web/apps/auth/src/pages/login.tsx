import { AdminLoginScreen } from "@/components/auth-workers/AdminLogin";
import { getAdminSession } from "@/components/auth-workers/api";
import { LoadingIndicator } from "ente-base/components/loaders";
import { useRouter } from "next/router";
import React, { useEffect, useState } from "react";

/**
 * Site entry: the administrator signs in here with the single account
 * configured on the Worker. Anyone who already has a session skips straight to
 * the signed-in screens.
 */
const Page: React.FC = () => {
    const router = useRouter();
    const [checking, setChecking] = useState(true);

    useEffect(() => {
        const check = async () => {
            try {
                const session = await getAdminSession();
                if (session) {
                    await router.replace("/welcome");
                    return;
                }
            } catch {
                // An unreachable API is reported by the form on submit, which
                // is more useful than a dead screen here.
            }
            setChecking(false);
        };
        void check();
    }, [router]);

    if (checking) return <LoadingIndicator />;

    return <AdminLoginScreen />;
};

export default Page;
