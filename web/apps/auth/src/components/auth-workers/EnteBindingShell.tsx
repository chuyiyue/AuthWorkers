import type { AuthPageShellProps } from "ente-accounts/components/auth/AuthPageShell";
import React from "react";
import { AuthShell } from "../AuthShell";
import { EnteBindingNotice } from "./EnteBindingParts";

interface EnteBindingShellProps {
    children?: React.ReactNode;
    /** Hide the "optional source" line, e.g. on the sign-in step itself. */
    notice?: boolean;
    contentWidth?: AuthPageShellProps["contentWidth"];
}

/**
 * The one frame of the Ente binding flow.
 *
 * Every step puts its own form in here and nothing else: the upstream pages
 * that drive a step also render a shell of their own through the page config,
 * so a step that rendered one of those pages whole would sit a second brand
 * panel inside this one's content column and squeeze the form to a sliver. The
 * step pages therefore call the upstream presentation components directly.
 *
 * The notice and the step share the same column rather than being siblings of
 * the shell: two siblings under one fragment stack, which pushes the
 * viewport-height shell off the bottom of the screen.
 */
export const EnteBindingShell: React.FC<EnteBindingShellProps> = ({
    children,
    notice = true,
    contentWidth = 420,
}) => (
    <AuthShell brand="ente" contentWidth={contentWidth}>
        {notice && <EnteBindingNotice />}
        {children}
    </AuthShell>
);
