import type { AuthPageShellProps } from "ente-accounts/components/auth/AuthPageShell";
import React from "react";

/**
 * The shell the accounts pages reach for through the page config.
 *
 * The Ente binding flow already sits in a shell of its own, and a page that
 * asked either shell for a frame would end up with a brand panel inside a
 * content column: a second logout, a second wordmark, and a form squeezed into
 * whatever width was left. Filling the column the step is already in keeps the
 * viewport accounted for exactly once.
 */
export const EnteStepSlot: React.FC<Pick<AuthPageShellProps, "children">> = ({
    children,
}) => (
    <div
        style={{
            width: "100%",
            alignSelf: "stretch",
            display: "flex",
            flexDirection: "column",
            gap: "24px",
        }}
    >
        {children}
    </div>
);
