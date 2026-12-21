import { AdminLoginScreen } from "@/components/auth-workers/AdminLogin";
import React from "react";

/**
 * Screenshot harness for the sign-in screen.
 *
 * `/login` asks the Worker whether a session already exists before it draws
 * anything, and a static export has no Worker: the probe 404s, the page falls
 * back to the form, and the capture races the check. This page renders the same
 * `AdminLoginScreen` directly, still through `_app`, so the shot shows the
 * deployed panel without a session probe in the way.
 *
 * Gated on `NEXT_PUBLIC_VAULT_DEMO=1`, like the other harness pages.
 */
const enabled = process.env.NEXT_PUBLIC_VAULT_DEMO == "1";

const DemoLoginPage: React.FC = () => {
    if (!enabled)
        return <p style={{ padding: 24 }}>Screenshot harness, not available</p>;

    return <AdminLoginScreen />;
};

export default DemoLoginPage;
