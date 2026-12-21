import { LoadingIndicator } from "ente-base/components/loaders";
import React from "react";
import { useAdminSession } from "./session";

/**
 * Renders `children` only for a signed-in administrator. This deployment has a
 * single entry point (the admin login), so every screen behind it goes through
 * this gate instead of repeating the check. While the session is being read the
 * screen shows a loader; a signed-out visitor is redirected by the hook.
 */
export const RequireAdminSession: React.FC<React.PropsWithChildren> = ({
    children,
}) => {
    const { state } = useAdminSession();

    if (state.status == "checking") return <LoadingIndicator />;
    if (state.status != "signed-in") return <></>;

    return <>{children}</>;
};
