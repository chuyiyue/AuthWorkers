import { useAdminLogout } from "@/components/auth-workers/session";
import { LoadingIndicator } from "ente-base/components/loaders";
import React, { useEffect } from "react";

/**
 * Signing out is a navigation, not a screen: the toolbar and settings menu both
 * land here, this page calls the Worker and replaces itself with the login
 * screen. Keeping it a route means the browser back button cannot return to a
 * signed-in screen after the session is gone.
 */
const Page: React.FC = () => {
    const { logout } = useAdminLogout();

    useEffect(() => void logout(), [logout]);

    return <LoadingIndicator />;
};

export default Page;
