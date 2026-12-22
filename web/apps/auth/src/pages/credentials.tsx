import { EntePasskeyUnavailable } from "@/components/auth-workers/EnteBindingParts";
import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import { Notice } from "@/components/auth-workers/primitives";
import {
    BindingError,
    bindVerifiedEnteAccount,
} from "@/services/auth-workers/vault/bind-account";
import {
    CredentialsForm,
    PasswordForm,
} from "ente-accounts/components/auth/CredentialsForm";
import { SecondFactorChoice } from "ente-accounts/components/SecondFactorChoice";
import { sessionExpiredDialogAttributes } from "ente-accounts/components/utils/dialog";
import { useSecondFactorChoiceIfNeeded } from "ente-accounts/components/utils/second-factor-choice";
import {
    VerifyMasterPasswordForm,
    type VerifyMasterPasswordFormProps,
} from "ente-accounts/components/VerifyMasterPasswordForm";
import {
    savedIsFirstLogin,
    savedKeyAttributes,
    savedPartialLocalUser,
    savedSRPAttributes,
    saveIsFirstLogin,
    saveKeyAttributes,
    saveSRPAttributes,
    updateSavedLocalUser,
} from "ente-accounts/services/accounts-db";
import { decryptBox } from "ente-accounts/services/crypto";
import {
    masterKeyFromSession,
    saveMasterKeyInSessionAndSafeStore,
    stashKeyEncryptionKeyInSessionStore,
    unstashKeyEncryptionKeyFromSession,
    updateSessionFromElectronSafeStorageIfNeeded,
} from "ente-accounts/services/prelogin-session";
import { appHomeRoute, stashRedirect } from "ente-accounts/services/redirect";
import { checkSessionValidity } from "ente-accounts/services/session";
import type { SRPAttributes } from "ente-accounts/services/srp";
import {
    completePendingSignup,
    generateSRPSetupAttributes,
    getAndSaveSRPAttributes,
    getSRPAttributes,
    setupSRP,
    verifySRP,
} from "ente-accounts/services/srp";
import {
    decryptAndStoreTokenIfNeeded,
    generateAndSaveInteractiveKeyAttributes,
    type KeyAttributes,
} from "ente-accounts/services/user";
import { LoadingIndicator } from "ente-base/components/loaders";
import { useBaseContext } from "ente-base/context";
import { isDevBuild } from "ente-base/env";
import { clearLocalStorage } from "ente-base/local-storage";
import log from "ente-base/log";
import { customAPIHost } from "ente-base/origins";
import {
    ensureAuthToken,
    saveAuthToken,
    savedAuthToken,
} from "ente-base/token";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useState } from "react";

/**
 * Password step of the Ente binding flow.
 *
 * The form is upstream's; the checks around it are upstream `/credentials`',
 * minus that page's shell: rendering the page whole would put its brand panel
 * inside the binding screen's content column.
 */
const Page: React.FC = () => {
    const { logout, showMiniDialog } = useBaseContext();

    const [passkeyRequired, setPasskeyRequired] = useState(false);
    const [bindingError, setBindingError] = useState<string | undefined>();
    const [userEmail, setUserEmail] = useState<string>("");
    const [keyAttributes, setKeyAttributes] = useState<
        KeyAttributes | undefined
    >(undefined);
    const [srpAttributes, setSRPAttributes] = useState<
        SRPAttributes | undefined
    >(undefined);
    const [sessionValidityCheck, setSessionValidityCheck] = useState<
        Promise<void> | undefined
    >(undefined);
    const [host, setHost] = useState<string | undefined>();

    const {
        secondFactorChoiceProps,
        userVerificationResultAfterResolvingSecondFactorChoice,
    } = useSecondFactorChoiceIfNeeded();

    const router = useRouter();

    useEffect(() => {
        void customAPIHost().then(setHost);
    }, []);

    const validateSession = useCallback(async () => {
        const showSessionExpiredDialog = () =>
            showMiniDialog(sessionExpiredDialogAttributes(logout));

        try {
            const session = await checkSessionValidity();
            switch (session.status) {
                case "invalid":
                    showSessionExpiredDialog();
                    break;
                case "valid":
                    break;
                case "validButPasswordChanged":
                    saveKeyAttributes(session.updatedKeyAttributes);
                    saveSRPAttributes(session.updatedSRPAttributes);
                    // Set a flag that causes new interactive key attributes to
                    // be generated.
                    saveIsFirstLogin();
                    // This should be rare; instead of updating all the
                    // in-memory state, just reload the page.
                    window.location.reload();
            }
        } catch (e) {
            // Ignore errors; a potentially transient issue must not log the
            // user out.
            log.warn("Ignoring error when determining session validity", e);
        }
    }, [logout, showMiniDialog]);

    const finishBinding = useCallback(
        async (accountId: number, email: string, masterKey: string) => {
            setBindingError(undefined);
            try {
                await bindVerifiedEnteAccount(
                    accountId,
                    email,
                    await ensureAuthToken(),
                    masterKey,
                );
                await router.replace("/data-sources");
            } catch (error) {
                log.error("Failed to bind Ente account", error);
                setBindingError(bindingErrorMessage(error));
            }
        },
        [router],
    );

    const postVerification = useCallback(
        async (
            userEmail: string,
            masterKey: string,
            kek: string,
            keyAttributes: KeyAttributes,
        ) => {
            await decryptAndStoreTokenIfNeeded(keyAttributes, masterKey);
            await completePendingSignup(userEmail, await ensureAuthToken());
            await saveMasterKeyInSessionAndSafeStore(masterKey);
            try {
                let srpAttributes = savedSRPAttributes();
                if (!srpAttributes) {
                    srpAttributes = await getSRPAttributes(userEmail);
                    if (srpAttributes) {
                        saveSRPAttributes(srpAttributes);
                    } else {
                        await setupSRP(await generateSRPSetupAttributes(kek));
                        await getAndSaveSRPAttributes(userEmail);
                    }
                }
            } catch (e) {
                log.error("SRP migration failed", e);
            }
            const accountId = savedPartialLocalUser()?.id;
            if (accountId === undefined) {
                setBindingError(t("aw_binding_failed"));
                return;
            }
            await finishBinding(accountId, userEmail, masterKey);
        },
        [finishBinding],
    );

    useEffect(() => {
        void (async () => {
            const user = savedPartialLocalUser();
            const userEmail = user?.email;
            if (!userEmail) {
                await router.replace("/");
                return;
            }

            await updateSessionFromElectronSafeStorageIfNeeded();
            const storedMasterKey = await masterKeyFromSession();
            if (storedMasterKey && (await savedAuthToken())) {
                if (user.id !== undefined) {
                    await finishBinding(user.id, userEmail, storedMasterKey);
                    return;
                }
                await router.replace(appHomeRoute);
                return;
            }

            setUserEmail(userEmail);
            if (user.token) setSessionValidityCheck(validateSession());

            const kek = await unstashKeyEncryptionKeyFromSession();
            const keyAttributes = savedKeyAttributes();

            // Refreshing an existing tab, or the desktop app: the stashed KEK
            // decrypts the master key without asking for the password again.
            if (kek && keyAttributes) {
                const masterKey = await decryptBox(
                    {
                        encryptedData: keyAttributes.encryptedKey,
                        nonce: keyAttributes.keyDecryptionNonce,
                    },
                    kek,
                );
                await postVerification(
                    userEmail,
                    masterKey,
                    kek,
                    keyAttributes,
                );
                return;
            }

            // Reauthentication in a new tab on the web app. Use previously
            // generated interactive key attributes to verify password.
            if (keyAttributes) {
                if (
                    !user.token &&
                    !user.encryptedToken &&
                    !user.pqEncryptedToken
                ) {
                    // TODO: Why? For now, add a dev mode circuit breaker.
                    if (isDevBuild) throw new Error("Unexpected case reached");
                    clearLocalStorage();
                    void router.replace("/");
                    return;
                }
                setKeyAttributes(keyAttributes);
                return;
            }

            // First login on a new client. `getKeyAttributes` from below will
            // be used during password verification to generate interactive key
            // attributes for subsequent reauthentications.
            const srpAttributes = savedSRPAttributes();
            if (srpAttributes) {
                setSRPAttributes(srpAttributes);
                return;
            }

            void router.replace("/");
        })();
    }, [router, validateSession, postVerification, finishBinding]);

    const getKeyAttributes: VerifyMasterPasswordFormProps["getKeyAttributes"] =
        useCallback(
            async (srpAttributes: SRPAttributes, kek: string) => {
                const {
                    id,
                    keyAttributes,
                    token,
                    encryptedToken,
                    pqEncryptedToken,
                    twoFactorSessionID,
                    passkeySessionID,
                } =
                    await userVerificationResultAfterResolvingSecondFactorChoice(
                        await verifySRP(srpAttributes, kek),
                    );

                saveIsFirstLogin();

                if (passkeySessionID) {
                    // The passkey hand-off cannot complete on this deployment,
                    // so it is not started; the flow stops on
                    // `EntePasskeyUnavailable`, which says why.
                    await stashKeyEncryptionKeyInSessionStore(kek);
                    updateSavedLocalUser({ passkeySessionID });
                    stashRedirect("/");
                    setPasskeyRequired(true);
                    return "redirecting-second-factor";
                } else if (twoFactorSessionID) {
                    await stashKeyEncryptionKeyInSessionStore(kek);
                    updateSavedLocalUser({
                        isTwoFactorEnabled: true,
                        twoFactorSessionID,
                    });
                    void router.push("/two-factor/verify");
                    return "redirecting-second-factor";
                } else {
                    if (token) await saveAuthToken(token);
                    updateSavedLocalUser({
                        id,
                        token,
                        encryptedToken,
                        pqEncryptedToken,
                        isTwoFactorEnabled: undefined,
                        twoFactorSessionID: undefined,
                        passkeySessionID: undefined,
                    });
                    if (keyAttributes) saveKeyAttributes(keyAttributes);
                    return keyAttributes;
                }
            },
            [userVerificationResultAfterResolvingSecondFactorChoice, router],
        );

    const handleVerifyMasterPassword: VerifyMasterPasswordFormProps["onVerify"] =
        useCallback(
            async (key, kek, keyAttributes, password) => {
                // The page reloads if any attributes changed, so the KEK
                // cannot have been generated from stale credentials. The
                // await only makes sure the check is done before we let
                // the user in.
                if (sessionValidityCheck) await sessionValidityCheck;

                const updatedKeyAttributes = savedIsFirstLogin()
                    ? await generateAndSaveInteractiveKeyAttributes(
                          password,
                          keyAttributes,
                          key,
                      )
                    : keyAttributes;

                await postVerification(
                    userEmail,
                    key,
                    kek,
                    updatedKeyAttributes,
                );
            },
            [postVerification, userEmail, sessionValidityCheck],
        );

    const handleRecover = useCallback(() => {
        void router.push("/recover");
    }, [router]);

    if (passkeyRequired) {
        return (
            <EnteBindingShell>
                <EntePasskeyUnavailable />
            </EnteBindingShell>
        );
    }

    if (!userEmail) {
        return <LoadingIndicator />;
    }

    if (!keyAttributes && !srpAttributes) {
        return <LoadingIndicator />;
    }

    return (
        <>
            <EnteBindingShell>
                {bindingError && <Notice>{bindingError}</Notice>}
                <CredentialsForm
                    userEmail={userEmail}
                    host={host}
                    passwordForm={
                        <VerifyMasterPasswordForm
                            decryptBox={decryptBox}
                            {...{
                                userEmail,
                                keyAttributes,
                                getKeyAttributes,
                                srpAttributes,
                            }}
                            submitButtonTitle={t("sign_in")}
                            onVerify={handleVerifyMasterPassword}
                            presentation={PasswordForm}
                        />
                    }
                    onRecover={handleRecover}
                    onChangeEmail={logout}
                />
            </EnteBindingShell>
            <SecondFactorChoice {...secondFactorChoiceProps} />
        </>
    );
};

const bindingErrorMessage = (error: unknown) => {
    if (error instanceof BindingError) {
        if (error.code === "vault-unavailable")
            return t("aw_binding_vault_unavailable");
        if (error.code === "session-disabled")
            return t("aw_binding_session_disabled");
    }
    return t("aw_binding_failed");
};

export default Page;
