import { useRouter } from "next/router";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAdminSession, logoutAdmin, type AdminSession } from "./api";

export type AdminSessionState =
    | { status: "checking" }
    | { status: "signed-out" }
    | { status: "signed-in"; session: AdminSession }
    | { status: "error" };

/**
 * Reads the Worker session once on mount. Until it resolves nothing that
 * depends on being signed in may render, so every signed-in route goes through
 * here and shows a loader while the check is in flight.
 *
 * The session is server state: it is never cached in local storage, and the
 * only thing this hook keeps is the username the Worker echoed back.
 */
export const useAdminSession = () => {
    const router = useRouter();
    const [state, setState] = useState<AdminSessionState>({
        status: "checking",
    });
    // Route changes remount nothing, so the initial check runs once.
    const started = useRef(false);

    const refresh = useCallback(async () => {
        try {
            const session = await getAdminSession();
            setState(
                session
                    ? { status: "signed-in", session }
                    : { status: "signed-out" },
            );
        } catch {
            setState({ status: "error" });
        }
    }, []);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void refresh();
    }, [refresh]);

    // A signed-out visitor never sees a signed-in screen, and the browser back
    // button must not restore one either.
    useEffect(() => {
        if (state.status != "signed-out") return;
        void router.replace("/login");
    }, [state, router]);

    return { state, refresh };
};

/**
 * Signs out through the Worker and lands on the login screen even if the
 * network call fails: the client cannot clear an HttpOnly cookie, so the
 * Worker remains the authority, but the UI must not keep showing private data.
 */
export const useAdminLogout = () => {
    const router = useRouter();
    const [isLoggingOut, setIsLoggingOut] = useState(false);

    const logout = useCallback(async () => {
        setIsLoggingOut(true);
        try {
            await logoutAdmin();
        } catch {
            // The redirect happens regardless; the session may already be gone.
        } finally {
            setIsLoggingOut(false);
            void router.replace("/login");
        }
    }, [router]);

    return { logout, isLoggingOut };
};
