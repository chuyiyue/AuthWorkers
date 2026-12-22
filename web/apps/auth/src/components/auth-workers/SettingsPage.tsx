import { Settings01Icon, ShieldKeyIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack } from "@mui/material";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { appBrandName, appVersion } from "./brand";
import { BrandLogo } from "./BrandLogo";
import { backTargetFor, settingsDestinations } from "./navigation";
import { useAdminSession } from "./session";
import { Card, Footnote, ListRow, PageShell } from "./ui";

/**
 * Settings, the app's only hub.
 *
 * Roye 09:13 moved everything here: 「右上角菜单布局优化，功能折叠进设置页…设置页内
 * 扁平列表不套娃」. So this page is one flat list — the code list, trash, data
 * sources, export and backup, about, the guide — each a row that leaves for its
 * screen, with no sections nested inside sections.
 *
 * Roye 2026-12-22 17:24 merged two of those rows into one: the sync history is
 * part of the data sources screen now, because "sync" and "data sources" were
 * the same list of accounts opened twice. The old `/settings`-linked
 * `/vault?panel=sync` entries are gone with it, so no function appears here
 * twice and nothing below has a second way in.
 *
 * What is *not* here any more is the vault's security section. The vault
 * password, the PIN and the lock timing went with the vault password itself
 * (09:11), so there is nothing left to configure: signing in opens the vault,
 * signing out closes it.
 */
const SettingsPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    const main = settingsDestinations.filter((entry) => !entry.secondary);
    const secondary = settingsDestinations.filter((entry) => entry.secondary);

    return (
        <PageShell
            title={t("settings")}
            subtitle={t("aw_settings_subtitle")}
            backTo={backTargetFor("/settings")}
        >
            <Card variant="plain">
                <ListRow
                    leading={
                        <Stack
                            direction="row"
                            sx={{ alignItems: "center", gap: 1 }}
                        >
                            <BrandLogo size={30} />
                        </Stack>
                    }
                    title={appBrandName}
                    description={`${t("aw_about_version", {
                        version: appVersion,
                    })} · ${t("aw_welcome_signed_in_as", {
                        username: state.session.username,
                    })}`}
                    last
                />
            </Card>

            <Card variant="plain">
                {main.map((destination, index) => (
                    <ListRow
                        key={destination.href}
                        last={index == main.length - 1}
                        leading={<RowIcon icon={destination.icon} />}
                        title={t(destination.labelKey)}
                        description={t(destination.bodyKey)}
                        onClick={() => void router.push(destination.href)}
                    />
                ))}
            </Card>

            <Card variant="plain">
                {secondary.map((destination) => (
                    <ListRow
                        key={destination.href}
                        last
                        leading={<RowIcon icon={destination.icon} />}
                        title={t(destination.labelKey)}
                        description={t(destination.bodyKey)}
                        onClick={() => void router.push(destination.href)}
                    />
                ))}
            </Card>

            <Stack
                direction="row"
                sx={{ gap: 0.5, alignItems: "center", px: 0.5 }}
            >
                <HugeiconsIcon
                    icon={Settings01Icon}
                    size={12}
                    strokeWidth={1.8}
                />
                <Footnote>{t("aw_settings_menu_note")}</Footnote>
            </Stack>
        </PageShell>
    );
};

export default SettingsPage;

/** The leading mark of a settings row: the same square for every entry. */
const RowIcon: React.FC<{ icon: typeof ShieldKeyIcon }> = ({ icon }) => (
    <Stack
        aria-hidden
        sx={(theme) => ({
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 30,
            height: 30,
            flexShrink: 0,
            borderRadius: "9px",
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
