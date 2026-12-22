import { ShieldKeyIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link, Stack, Typography } from "@mui/material";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import {
    appVersion,
    sourceRepoURL,
    upstreamCopyrightNotice,
    upstreamProjectURL,
} from "./brand";
import { rowIconRadius, rowIconSize } from "./design";
import { backTargetFor, settingsDestinations } from "./navigation";
import { useAdminSession } from "./session";
import { Card, ListRow, PageShell } from "./ui";

const SettingsPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();
    if (state.status != "signed-in") return null;

    return (
        <PageShell title={t("settings")} backTo={backTargetFor("/settings")}>
            <Card variant="plain">
                {settingsDestinations.map((destination, index) => (
                    <ListRow
                        key={destination.href}
                        last={index === settingsDestinations.length - 1}
                        leading={<RowIcon icon={destination.icon} />}
                        title={t(destination.labelKey)}
                        onClick={() =>
                            void router.push(
                                `${destination.href}${destination.href.includes("?") ? "&" : "?"}from=settings`,
                            )
                        }
                    />
                ))}
            </Card>
            <Typography
                component="footer"
                sx={{
                    fontSize: 11.5,
                    fontWeight: 500,
                    lineHeight: "16px",
                    letterSpacing: 0,
                    mt: -0.5,
                    color: "text.muted",
                }}
            >
                {t("aw_about_version", { version: appVersion })}
                {" · "}
                <Link href={sourceRepoURL}>{t("aw_source_code")}</Link>
                {" · "}
                <Link href={upstreamProjectURL} title={upstreamCopyrightNotice}>
                    Ente
                </Link>
            </Typography>
        </PageShell>
    );
};

export default SettingsPage;

/** The leading mark of a settings row: the same square for every entry, sized
 * from the shared row tokens so the icon column has one width and one radius. */
const RowIcon: React.FC<{ icon: typeof ShieldKeyIcon }> = ({ icon }) => (
    <Stack
        aria-hidden
        sx={(theme) => ({
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: rowIconSize,
            height: rowIconSize,
            flexShrink: 0,
            borderRadius: rowIconRadius,
            color: "text.muted",
            backgroundColor: "rgba(0, 0, 0, 0.04)",
            ...theme.applyStyles("dark", {
                backgroundColor: "rgba(255, 255, 255, 0.06)",
            }),
        })}
    >
        <HugeiconsIcon icon={icon} size={16} strokeWidth={1.8} />
    </Stack>
);
