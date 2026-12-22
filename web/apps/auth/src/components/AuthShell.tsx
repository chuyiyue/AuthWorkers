import { AuthPageShell } from "ente-accounts/components/auth/AuthPageShell";
import type { AuthPresentationConfig } from "ente-accounts/components/auth/styles";
import { t } from "i18next";
import type React from "react";

import { BrandWordmark, WordmarkVariant } from "./auth-workers/BrandWordmark";

interface AuthShellProps extends React.PropsWithChildren {
    /**
     * Which word the brand panel draws at the top left. `onme` is the product
     * word and stays the default; `auth` is the sign-in screen's word, matching
     * the toolbar; `ente` drops our wordmark so the Ente flows keep upstream's
     * own mark.
     */
    brand?: "onme" | "auth" | "ente";
    contentWidth?: 400 | 420;
    viewportHeight?: string;
    contentLayout?: "fill" | "page-scroll" | "content-scroll";
}

const authenticatorAuthTheme: AuthPresentationConfig = {
    primary: "#9610d6",
    primaryHover: "#8e0fcb",
    primaryActive: "#750ca8",
    focus: "#9610d6",
    focusDark: "#c76cff",
    link: "#000",
    linkDark: "#fff",
    termsLink: "#000",
    termsLinkDark: "#fff",
    passwordMessage: "#666",
    passwordMessageDark: "#999",
    textDisabledDark: "#808080",
    mobileBrandHeight: 196,
    illustrationHeights: { desktop: 245, tablet: 185, mobile: 137, wide: 278 },
};

export function AuthShell({
    children,
    brand = "onme",
    contentWidth,
    viewportHeight,
    contentLayout,
}: AuthShellProps): React.JSX.Element {
    return (
        <AuthPageShell
            brand={{
                logo:
                    brand === "auth" ? (
                        <BrandWordmark variant={WordmarkVariant.Auth} />
                    ) : brand === "onme" ? (
                        <BrandWordmark />
                    ) : undefined,
                headline: t("authenticator_auth_headline"),
                subtitle: t("photos_auth_subtitle"),
                bullets: [
                    t("authenticator_auth_free"),
                    t("photos_auth_no_ads_no_spying"),
                    t("auth_independently_audited"),
                ],
            }}
            // The shell defaults to Ente's ducky illustration. This app is not
            // Ente and does not ship that file; passing an empty node drops the
            // clip and its sparkle so nothing is requested and nothing breaks.
            illustration={<></>}
            presentationConfig={authenticatorAuthTheme}
            contentWidth={contentWidth}
            viewportHeight={viewportHeight}
            contentLayout={contentLayout}
        >
            {children}
        </AuthPageShell>
    );
}
