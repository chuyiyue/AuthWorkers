import type { AuthPageShellProps } from "ente-accounts/components/auth/AuthPageShell";
import React from "react";
import { AuthShell } from "../AuthShell";
import { EnteBindingNotice } from "./EnteBindingParts";

interface EnteBindingShellProps {
    children: React.ReactNode;
    /** Hide the "optional source" line, e.g. on the sign-in step itself. */
    notice?: boolean;
    contentWidth?: AuthPageShellProps["contentWidth"];
}

/**
 * One frame for every step of the Ente binding flow, including the step's own
 * header.
 *
 * The step is rendered inside the shell rather than beside it: a notice
 * returned before the shell would be its sibling, and two siblings under the
 * same fragment are laid out one above the other, which pushes the
 * viewport-height shell off the bottom of the screen.
 */
export const EnteBindingShell: React.FC<EnteBindingShellProps> = ({
    children,
    notice = true,
    contentWidth,
}) => (
    <AuthShell contentWidth={contentWidth}>
        {notice && <EnteBindingNotice />}
        {children}
    </AuthShell>
);
