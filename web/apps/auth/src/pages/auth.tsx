import type { ReadonlyEntryView } from "@/components/auth-workers/contract";
import { DataSourceFooter } from "@/components/auth-workers/DataSourceFooter";
import { ReadonlyCodeCard } from "@/components/auth-workers/ReadonlyCodeCard";
import { useAdminSession } from "@/components/auth-workers/session";
import { SourceFilter } from "@/components/auth-workers/SourceFilter";
import { AuthLayout, groundDark, groundLight } from "@/components/AuthLayout";
import { AuthShell } from "@/components/AuthShell";
import { masterKeyFromSession } from "@/services/account-keys";
import type { Code } from "@/services/code";
import {
    closeExtensionSignIn,
    finishExtensionSignIn,
    isExtensionPopup,
    openExtensionSignIn,
} from "@/services/extension";
import { popupCodes } from "@/services/extension-cache";
import {
    getAuthCodesAndTimeOffset,
    getAuthenticatorKey,
    type AuthCodesAndTimeOffset,
} from "@/services/remote";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { Box, Button, Stack, Typography } from "@mui/material";
import { Button as AuthButton } from "ente-accounts/components/auth/Button";
import { ScreenHeader } from "ente-accounts/components/auth/ScreenHeader";
import { sessionExpiredDialogAttributes } from "ente-accounts/components/utils/dialog";
import { stashRedirect } from "ente-accounts/services/redirect";
import { isExtension } from "ente-base/app";
import { LoadingIndicator } from "ente-base/components/loaders";
import { useBaseContext } from "ente-base/context";
import { isHTTP401Error } from "ente-base/http";
import log from "ente-base/log";
import { t } from "i18next";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useState } from "react";

const ExtensionUnlock = dynamic(() => import("@/components/ExtensionUnlock"), {
    loading: () => <LoadingIndicator />,
});

/**
 * Wraps upstream's grid so nothing renders for a signed-out visitor. The admin
 * session is this deployment's only entry; the Ente session underneath is the
 * data source binding and is checked by `fetchCodes` as before.
 */
const Page: React.FC = () => {
    const { state } = useAdminSession();

    if (state.status == "checking") return <LoadingIndicator />;
    if (state.status != "signed-in") return <></>;

    return <CodeGrid />;
};

export default Page;

/**
 * Display shape for a card. Codes coming from the bound Ente data source are
 * read-only; `entry` carries the fields the grid needs that `Code` does not
 * (pinned, tags) until the canonical contract is wired in.
 */
interface GridEntry {
    code: Code;
    entry: ReadonlyEntryView;
}

const CodeGrid: React.FC = () => {
    const { logout, showMiniDialog, onGenericError } = useBaseContext();

    const router = useRouter();
    const [codes, setCodes] = useState<Code[]>([]);
    const [timeOffset, setTimeOffset] = useState(0);
    const [searchTerm, setSearchTerm] = useState("");
    const [sourceFilter, setSourceFilter] = useState("all");
    const [view, setView] = useState<
        | "loading"
        | "login"
        | "unlock"
        | "signed-in"
        | "expired"
        | "error"
        | "codes"
    >("loading");

    const fetchCodes = useCallback(async () => {
        setView("loading");
        try {
            let result: AuthCodesAndTimeOffset;
            if (isExtensionPopup()) {
                const popupResult = await popupCodes(
                    ({ codes, timeOffset }) => {
                        setCodes(codes);
                        setTimeOffset(timeOffset ?? 0);
                        setView("codes");
                    },
                );
                if (typeof popupResult === "string") {
                    setCodes([]);
                    setView(popupResult);
                    return;
                }
                result = popupResult;
            } else {
                const masterKey = await masterKeyFromSession();
                if (!masterKey) {
                    stashRedirect("/auth");
                    await router.push("/login-ente");
                    return;
                }
                if (isExtension) {
                    const signedIn = await finishExtensionSignIn(masterKey);
                    setView(signedIn ? "signed-in" : "expired");
                    return;
                }
                const authenticatorKey = await getAuthenticatorKey(masterKey);
                result = await getAuthCodesAndTimeOffset(authenticatorKey);
            }
            setCodes(result.codes);
            setTimeOffset(result.timeOffset ?? 0);
        } catch (e) {
            log.error("Failed to fetch codes", e);
            if (isHTTP401Error(e)) {
                if (isExtensionPopup()) {
                    setCodes([]);
                    setView("login");
                }
                showMiniDialog(sessionExpiredDialogAttributes(logout));
                return;
            }
            if (isExtension) {
                setView("error");
                return;
            }
        }
        setView("codes");
    }, [router, logout, showMiniDialog]);

    useEffect(() => void fetchCodes(), [fetchCodes]);

    if (view === "loading") return <LoadingIndicator />;

    const isPopup = isExtensionPopup();
    if (view === "signed-in" || view === "expired") {
        const expired = view === "expired";
        return (
            <AuthShell>
                <ScreenHeader
                    title={
                        expired
                            ? t("auth_extension_sign_in_expired")
                            : t("auth_extension_signed_in")
                    }
                    subtitle={
                        expired
                            ? t("auth_extension_restart_sign_in")
                            : t("auth_extension_open_codes")
                    }
                />
                <AuthButton
                    fullWidth
                    onClick={() =>
                        void closeExtensionSignIn().catch(onGenericError)
                    }
                >
                    {expired ? t("close") : t("done")}
                </AuthButton>
            </AuthShell>
        );
    }

    if (view === "unlock") {
        return (
            <Box sx={{ width: 400 }}>
                <ExtensionUnlock onUnlock={() => void fetchCodes()} />
            </Box>
        );
    }

    if (view === "login") {
        return (
            <Box sx={{ width: 400 }}>
                <AuthShell viewportHeight="auto">
                    <AuthButton
                        fullWidth
                        onClick={() =>
                            void openExtensionSignIn().catch(onGenericError)
                        }
                    >
                        {t("login")}
                        <OpenInNewIcon
                            sx={{
                                ml: 1,
                                fontSize: 18,
                                verticalAlign: "middle",
                            }}
                        />
                    </AuthButton>
                </AuthShell>
            </Box>
        );
    }

    if (view === "error" && !isPopup) {
        return (
            <AuthShell>
                <Typography role="alert">{t("generic_error_retry")}</Typography>
                <AuthButton fullWidth onClick={() => void fetchCodes()}>
                    {t("retry")}
                </AuthButton>
            </AuthShell>
        );
    }

    const entries: GridEntry[] = codes.map((code) => ({
        code,
        entry: {
            id: code.id,
            issuer: code.issuer,
            account: code.account ?? "",
            type: code.type,
            pinned: !!code.codeDisplay?.pinned,
            tags: [],
            readonly: true,
        },
    }));

    const lcSearch = searchTerm.toLowerCase();
    const filteredCodes = entries.filter(
        ({ code }) =>
            code.issuer.toLowerCase().includes(lcSearch) ||
            code.account?.toLowerCase().includes(lcSearch) ||
            code.codeDisplay?.note?.toLowerCase().includes(lcSearch),
    );

    const layout = (
        <AuthLayout searchTerm={searchTerm} onSearchTermChange={setSearchTerm}>
            <SourceFilter
                value={sourceFilter}
                onChange={setSourceFilter}
                sources={[
                    { id: "all", label: t("aw_source_all") },
                    { id: "ente", label: t("aw_source_ente") },
                ]}
                disabledReason={t("aw_source_filter_single_reason")}
            />
            {view === "error" ? (
                <Stack
                    sx={{
                        flex: 1,
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 2,
                        p: 3,
                    }}
                >
                    <Typography role="alert" variant="h6">
                        {t("auth_load_codes_failed")}
                    </Typography>
                    <Button
                        variant="contained"
                        onClick={() => void fetchCodes()}
                    >
                        {t("retry")}
                    </Button>
                </Stack>
            ) : codes.length == 0 ? (
                <DataSourceFooter empty />
            ) : (
                <Stack
                    sx={{ flex: 1, px: { xs: 2, sm: 3 }, pt: { xs: 1, sm: 3 } }}
                >
                    {filteredCodes.length == 0 ? (
                        <Typography
                            sx={{
                                textAlign: "center",
                                mt: 6,
                                color: "text.muted",
                            }}
                        >
                            {t("no_results")}
                        </Typography>
                    ) : (
                        <Box
                            sx={{
                                display: "grid",
                                "--gap": { xs: "12px", sm: "20px" },
                                gridTemplateColumns:
                                    "repeat(auto-fill, minmax(min(100%, max(340px, (100% - 3 * var(--gap)) / 4)), 1fr))",
                                gap: "var(--gap)",
                            }}
                        >
                            {filteredCodes.map(({ code, entry }) => (
                                <ReadonlyCodeCard
                                    key={code.id}
                                    {...{ code, timeOffset, entry }}
                                />
                            ))}
                        </Box>
                    )}
                    {!isPopup && <Footer />}
                </Stack>
            )}
        </AuthLayout>
    );
    return isPopup ? (
        <Box sx={{ width: 400, height: 600 }}>{layout}</Box>
    ) : (
        layout
    );
};

const Footer: React.FC = () => (
    <Box
        sx={(theme) => ({
            mt: "auto",
            pt: 6,
            pb: { xs: 2, sm: 3 },
            [theme.breakpoints.down("sm")]: {
                position: "sticky",
                bottom: 0,
                zIndex: 3,
                mx: -2,
                pt: 6,
                background: `linear-gradient(to bottom, transparent, ${groundLight} 32px)`,
                ...theme.applyStyles("dark", {
                    background: `linear-gradient(to bottom, transparent, ${groundDark} 32px)`,
                }),
            },
        })}
    >
        <DataSourceFooter />
    </Box>
);
