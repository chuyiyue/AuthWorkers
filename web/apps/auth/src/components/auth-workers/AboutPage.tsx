import { ArrowUpRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack, Typography } from "@mui/material";
import { t } from "i18next";
import React from "react";
import {
    appBrandName,
    appVersion,
    licenseURL,
    sourceRepoURL,
    upstreamCopyrightNotice,
    upstreamProductURL,
    upstreamProjectURL,
} from "./brand";
import { BrandLogo } from "./BrandLogo";
import { fontSize } from "./design";
import { backTargetFor } from "./navigation";
import { Card, Footnote, ListRow, PageShell } from "./ui";

/**
 * About.
 *
 * Three blocks, all of them the shared card and list row: who this is, where the
 * code and its upstream live, and the notices. The product name is `onme`,
 * lower case, here as everywhere else — only the toolbar word reads `auth`.
 */
const AboutPage: React.FC = () => (
    <PageShell title={t("aw_about_title")} backTo={backTargetFor("/about")}>
        <Card>
            <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
                <BrandLogo size={34} />
                <Stack sx={{ gap: "2px", minWidth: 0 }}>
                    <Typography
                        component="h2"
                        sx={{
                            m: 0,
                            fontSize: fontSize.sectionTitle + 1.5,
                            fontWeight: 700,
                            lineHeight: "22px",
                        }}
                    >
                        {appBrandName}
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: fontSize.caption,
                            fontWeight: 500,
                            color: "text.muted",
                        }}
                    >
                        {t("aw_about_version", { version: appVersion })}
                    </Typography>
                </Stack>
            </Stack>
            <Typography
                component="p"
                sx={{
                    m: 0,
                    mt: 1.25,
                    fontSize: fontSize.body,
                    fontWeight: 500,
                    lineHeight: "19px",
                    color: "text.muted",
                    textWrap: "pretty",
                }}
            >
                {t("aw_about_identity_body")}
            </Typography>
        </Card>

        <Card variant="plain">
            <LinkRow
                title={t("aw_about_source_code")}
                href={sourceRepoURL}
            />
            <LinkRow
                title={t("aw_about_upstream_project")}
                href={upstreamProjectURL}
            />
            <LinkRow
                title={t("aw_about_upstream_product")}
                href={upstreamProductURL}
            />
            <LinkRow title={t("aw_about_license")} href={licenseURL} last />
        </Card>

        <Card>
            <Stack sx={{ gap: 0.5 }}>
                {[
                    upstreamCopyrightNotice,
                    t("aw_about_derivative_notice"),
                    t("aw_about_icon_source"),
                ].map((line) => (
                    <Typography
                        key={line}
                        component="p"
                        sx={{
                            m: 0,
                            fontSize: fontSize.micro,
                            fontWeight: 500,
                            lineHeight: "16px",
                            color: "text.muted",
                            textWrap: "pretty",
                        }}
                    >
                        {line}
                    </Typography>
                ))}
            </Stack>
        </Card>

        <Footnote>{t("aw_about_no_telemetry")}</Footnote>
    </PageShell>
);

export default AboutPage;

/**
 * One link in the about list: the shared row, drawn as an anchor so the browser
 * keeps its own affordances (open in a new tab, copy the address), with the
 * out-arrow as the shared row's trailing mark.
 */
const LinkRow: React.FC<{ title: string; href: string; last?: boolean }> = ({
    title,
    href,
    last,
}) => (
    <ListRow
        title={title}
        href={href}
        last={last}
        trailing={
            <HugeiconsIcon
                icon={ArrowUpRight01Icon}
                size={14}
                strokeWidth={2}
            />
        }
    />
);
