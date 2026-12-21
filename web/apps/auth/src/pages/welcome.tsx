import OnboardingPage from "@/components/auth-workers/OnboardingPage";
import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import { homeRoute } from "@/components/auth-workers/navigation";
import { LoadingIndicator } from "ente-base/components/loaders";
import { useRouter } from "next/router";
import React, { useEffect } from "react";

/**
 * `/welcome` used to be the settings screen, which is why old links and the
 * browser history still point at it. It is neither home nor settings now: a
 * signed-in visitor is taken to the code list, and the guide itself only opens
 * with `?guide=1`, so the URL never shows settings content under the name
 * "welcome".
 */
const Page: React.FC = () => {
    const router = useRouter();
    const wantsGuide = router.query.guide === "1";

    useEffect(() => {
        if (!router.isReady || wantsGuide) return;
        void router.replace(homeRoute);
    }, [router, wantsGuide]);

    if (!wantsGuide) return <LoadingIndicator />;

    return (
        <RequireAdminSession>
            <OnboardingPage />
        </RequireAdminSession>
    );
};

export default Page;
