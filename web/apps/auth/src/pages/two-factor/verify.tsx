import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import { TwoFactorForm } from "ente-accounts/components/auth/TwoFactorForm";
import {
    savedPartialLocalUser,
    saveKeyAttributes,
    updateSavedLocalUser,
} from "ente-accounts/services/accounts-db";
import { unstashRedirect } from "ente-accounts/services/redirect";
import {
    resetSavedLocalUserTokens,
    verifyTwoFactor,
} from "ente-accounts/services/user";
import { useBaseContext } from "ente-base/context";
import { isNamedError } from "ente-base/error";
import { useRouter } from "next/router";
import { useCallback, useEffect, useState } from "react";

/**
 * Two-factor step of the Ente binding flow.
 *
 * The form is upstream's; the checks around it are upstream
 * `/two-factor/verify`'s, minus that page's shell.
 */
const Page: React.FC = () => {
    const { logout } = useBaseContext();

    const [twoFactorSessionID, setTwoFactorSessionID] = useState("");

    const router = useRouter();

    useEffect(() => {
        const user = savedPartialLocalUser();
        if (!user?.email || !user.twoFactorSessionID) {
            void router.replace("/");
        } else if (
            !user.isTwoFactorEnabled &&
            (user.encryptedToken || user.pqEncryptedToken || user.token)
        ) {
            void router.replace("/credentials");
        } else {
            setTwoFactorSessionID(user.twoFactorSessionID);
        }
    }, [router]);

    const handleSubmit = useCallback(
        async (otp: string) => {
            try {
                const response = await verifyTwoFactor(otp, twoFactorSessionID);
                await resetSavedLocalUserTokens(response);
                updateSavedLocalUser({ twoFactorSessionID: undefined });
                saveKeyAttributes(response.keyAttributes);
                await router.push(unstashRedirect() ?? "/credentials");
            } catch (e) {
                if (isNamedError(e, "session_expired")) {
                    logout();
                } else {
                    throw e;
                }
            }
        },
        [logout, router, twoFactorSessionID],
    );

    const handleRecover = useCallback(
        () => void router.push("/two-factor/recover"),
        [router],
    );

    return (
        <EnteBindingShell>
            <TwoFactorForm
                onSubmit={handleSubmit}
                onRecover={handleRecover}
                onChangeEmail={logout}
            />
        </EnteBindingShell>
    );
};

export default Page;
