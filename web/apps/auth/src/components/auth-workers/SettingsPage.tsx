import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Link, Typography } from "@mui/material";
import {
    RowButton,
    RowButtonDivider,
    RowButtonGroup,
} from "ente-base/components/RowButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import {
    appVersion,
    sourceRepoURL,
    upstreamCopyrightNotice,
    upstreamProjectURL,
} from "./brand";
import { backTargetFor, settingsDestinations } from "./navigation";
import { useAdminSession } from "./session";
import { ListIcon, PageShell } from "./ui";

const SettingsPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();
    if (state.status != "signed-in") return null;

    return (
        <PageShell title={t("settings")} backTo={backTargetFor("/settings")}>
            <RowButtonGroup>
                {settingsDestinations.map(({ href, labelKey, icon }, index) => (
                    <React.Fragment key={href}>
                        {index > 0 && <RowButtonDivider />}
                        <RowButton
                            startIcon={<ListIcon icon={icon} />}
                            label={t(labelKey)}
                            endIcon={<ListIcon icon={ArrowRight01Icon} />}
                            onClick={() =>
                                void router.push(
                                    `${href}${href.includes("?") ? "&" : "?"}from=settings`,
                                )
                            }
                        />
                    </React.Fragment>
                ))}
            </RowButtonGroup>
            <Typography component="footer" variant="mini" color="text.muted">
                {appVersion}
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
