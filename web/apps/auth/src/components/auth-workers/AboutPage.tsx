import { ArrowUpRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, Stack, Typography } from "@mui/material";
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
import { AuthWorkersCard, InfoHint, SectionHeader } from "./primitives";
import { SettingsShell } from "./SettingsShell";

/**
 * About. States the brand plainly, names the upstream project, and keeps the
 * version, copyright notices and source links that the license requires. No
 * third-party analytics and no remote account lookups appear here because
 * none exist in this build.
 */
const AboutPage: React.FC = () => (
    <SettingsShell title={t("aw_about_title")} backTo="/settings">
        <AuthWorkersCard>
            <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
                <Box
                    component="img"
                    src="/images/app-icons/auth-workers.svg"
                    alt=""
                    draggable={false}
                    sx={{ width: 48, height: 48 }}
                />
                <Stack sx={{ gap: 0.25 }}>
                    <Typography
                        component="h2"
                        sx={{ fontSize: 17, fontWeight: 700 }}
                    >
                        {appBrandName}
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: 13,
                            fontWeight: 500,
                            color: "text.muted",
                        }}
                    >
                        {t("aw_about_version", { version: appVersion })}
                    </Typography>
                </Stack>
            </Stack>
        </AuthWorkersCard>

        <AuthWorkersCard>
            <Stack sx={{ gap: 1 }}>
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    <SectionHeader title={t("aw_about_identity_title")} />
                    <InfoHint text={t("aw_about_identity_hint")} />
                </Stack>
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: 13,
                        fontWeight: 500,
                        lineHeight: "20px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {t("aw_about_identity_body")}
                </Typography>
            </Stack>
        </AuthWorkersCard>

        <AuthWorkersCard>
            <Stack sx={{ gap: 1.5 }}>
                <SectionHeader title={t("aw_about_links_title")} />
                <ExternalLink
                    label={t("aw_about_source_code")}
                    href={sourceRepoURL}
                />
                <ExternalLink
                    label={t("aw_about_upstream_project")}
                    href={upstreamProjectURL}
                />
                <ExternalLink
                    label={t("aw_about_upstream_product")}
                    href={upstreamProductURL}
                />
                <ExternalLink label={t("aw_about_license")} href={licenseURL} />
            </Stack>
        </AuthWorkersCard>

        <AuthWorkersCard>
            <Stack sx={{ gap: 0.75 }}>
                <SectionHeader title={t("aw_about_colophon_title")} />
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: 12,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "text.muted",
                    }}
                >
                    {upstreamCopyrightNotice}
                </Typography>
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: 12,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "text.muted",
                    }}
                >
                    {t("aw_about_derivative_notice")}
                </Typography>
                <Typography
                    component="p"
                    sx={{ m: 0, fontSize: 12, color: "text.faint" }}
                >
                    {t("aw_about_no_telemetry")}
                </Typography>
            </Stack>
        </AuthWorkersCard>
    </SettingsShell>
);

export default AboutPage;

const ExternalLink: React.FC<{ label: string; href: string }> = ({
    label,
    href,
}) => (
    <Box
        component="a"
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        sx={(theme) => ({
            display: "inline-flex",
            alignItems: "center",
            gap: 0.5,
            fontSize: 13,
            fontWeight: 600,
            color: "accent.main",
            textDecoration: "underline",
            textUnderlineOffset: "2px",
            "&:focus-visible": {
                outline: "2px solid",
                outlineOffset: 2,
                outlineColor: "accent.main",
            },
            ...theme.applyStyles("dark", { color: "#c76cff" }),
        })}
    >
        {label}
        <HugeiconsIcon icon={ArrowUpRight01Icon} size={14} strokeWidth={2} />
    </Box>
);
