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
import { BrandLogo } from "./BrandLogo";
import { backTargetFor } from "./navigation";
import { AuthWorkersCard } from "./primitives";
import { SettingsShell } from "./SettingsShell";

/**
 * About.
 *
 * Round two tightened this screen: the identity card holds the wordmark, the
 * version and the one-line description together instead of spreading three
 * things across two cards with an ⓘ between them, the links are a compact list
 * rather than four paragraphs, and the notices share one block at the bottom.
 * The product name is `onme`, lower case, here as everywhere else.
 */
const AboutPage: React.FC = () => (
    <SettingsShell title={t("aw_about_title")} backTo={backTargetFor("/about")}>
        <AuthWorkersCard>
            <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
                <BrandLogo size={34} />
                <Stack sx={{ gap: 0.25, minWidth: 0 }}>
                    <Typography
                        component="h2"
                        sx={{ fontSize: 17, fontWeight: 700 }}
                    >
                        {appBrandName}
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: 12.5,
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
                    fontSize: 12.5,
                    fontWeight: 500,
                    lineHeight: "19px",
                    color: "text.muted",
                    textWrap: "pretty",
                }}
            >
                {t("aw_about_identity_body")}
            </Typography>
        </AuthWorkersCard>

        <AuthWorkersCard sx={{ p: 0, overflow: "hidden" }}>
            <LinkRow label={t("aw_about_source_code")} href={sourceRepoURL} />
            <LinkRow
                label={t("aw_about_upstream_project")}
                href={upstreamProjectURL}
            />
            <LinkRow
                label={t("aw_about_upstream_product")}
                href={upstreamProductURL}
            />
            <LinkRow label={t("aw_about_license")} href={licenseURL} last />
        </AuthWorkersCard>

        <AuthWorkersCard>
            <Stack sx={{ gap: 0.5 }}>
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: 11.5,
                        fontWeight: 500,
                        lineHeight: "17px",
                        color: "text.muted",
                    }}
                >
                    {upstreamCopyrightNotice}
                </Typography>
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: 11.5,
                        fontWeight: 500,
                        lineHeight: "17px",
                        color: "text.muted",
                    }}
                >
                    {t("aw_about_derivative_notice")}
                </Typography>
                <Typography
                    component="p"
                    sx={{
                        m: 0,
                        fontSize: 11.5,
                        fontWeight: 500,
                        lineHeight: "17px",
                        color: "text.muted",
                    }}
                >
                    {t("aw_about_icon_source")}
                </Typography>
                <Typography
                    component="p"
                    sx={{ m: 0, fontSize: 11.5, color: "text.faint" }}
                >
                    {t("aw_about_no_telemetry")}
                </Typography>
            </Stack>
        </AuthWorkersCard>
    </SettingsShell>
);

export default AboutPage;

/** One link in the about list: label on the left, out-arrow on the right. */
const LinkRow: React.FC<{ label: string; href: string; last?: boolean }> = ({
    label,
    href,
    last,
}) => (
    <Stack
        component="a"
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        direction="row"
        sx={(theme) => ({
            alignItems: "center",
            gap: 1,
            minHeight: 44,
            px: 2,
            textDecoration: "none",
            color: "text.base",
            borderBottom: "1px solid",
            borderColor: "stroke.faint",
            ...(last && { borderBottom: "none" }),
            "&:hover": { backgroundColor: "#fafafa" },
            "&:focus-visible": {
                outline: "2px solid",
                outlineOffset: -2,
                outlineColor: "accent.main",
            },
            ...theme.applyStyles("dark", {
                borderColor: "#2b2b2b",
                "&:hover": { backgroundColor: "#282828" },
            }),
        })}
    >
        <Typography sx={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>
            {label}
        </Typography>
        <Box sx={{ display: "flex", color: "text.faint" }}>
            <HugeiconsIcon icon={ArrowUpRight01Icon} size={14} strokeWidth={2} />
        </Box>
    </Stack>
);
