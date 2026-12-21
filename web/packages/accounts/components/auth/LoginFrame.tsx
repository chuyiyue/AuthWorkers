import { styled } from "@mui/material";
import React, { useRef, useState } from "react";
import { DevSettingsDialog } from "./DevSettingsDialog";

interface LoginFrameProps extends React.PropsWithChildren {
    onHostChanged: () => void;
}

export function LoginFrame({
    children,
    onHostChanged,
}: LoginFrameProps): React.JSX.Element {
    const [showDevSettings, setShowDevSettings] = useState(false);
    const tapCount = useRef(0);

    const countDevSettingsTap = () => {
        tapCount.current += 1;
        if (tapCount.current == 7) {
            tapCount.current = 0;
            setShowDevSettings(true);
        }
    };

    const handleBackgroundClick: React.MouseEventHandler = (event) => {
        if (!shouldAllowChangingAPIOrigin()) return;
        if (showDevSettings) return;
        if (
            event.target instanceof Element &&
            event.target.closest(
                'button, a, input, textarea, select, [role="button"]',
            )
        ) {
            return;
        }
        countDevSettingsTap();
    };

    const handleClose = () => {
        setShowDevSettings(false);
        onHostChanged();
    };

    return (
        <Root onClick={handleBackgroundClick}>
            {children}
            <DevSettingsDialog open={showDevSettings} onClose={handleClose} />
        </Root>
    );
}

const Root = styled("div")({
    // Fills the page it is placed in (the shell that owns the viewport height),
    // instead of asking for a viewport of its own. `align-self: stretch` keeps
    // the browser from shrinking it to its minimum width when the shell centres
    // its content, which would collapse the form to zero width.
    width: "100%",
    alignSelf: "stretch",
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
});

const shouldAllowChangingAPIOrigin = () => {
    const hostname = new URL(window.location.origin).hostname;
    return !(
        hostname.endsWith(".ente.com") ||
        hostname.endsWith(".ente.io") ||
        hostname.endsWith(".ente.sh")
    );
};
