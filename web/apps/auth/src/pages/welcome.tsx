import { homeRoute } from "@/components/auth-workers/navigation";
import { useRouter } from "next/router";
import { useEffect } from "react";

export default function LegacyWelcomeRedirect() {
    const router = useRouter();
    useEffect(() => {
        if (router.isReady) void router.replace(homeRoute);
    }, [router, router.isReady]);
    return null;
}
