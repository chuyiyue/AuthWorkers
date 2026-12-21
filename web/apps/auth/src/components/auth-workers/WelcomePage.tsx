import {
    ArrowRight01Icon,
    DatabaseIcon,
    DatabaseRestoreIcon,
    FileDownloadIcon,
    InformationCircleIcon,
    Logout03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { ButtonBase, Stack, Typography, type Theme } from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { appBrandName, appVersion } from "./brand";
import { DataSourceIcon } from "./DataSourceIdentity";
import { ReadonlyStatusChip } from "./DataSourcePieces";
import { demoReadonlyStatus } from "./demo";
import { AuthWorkersCard, DisabledNote, InfoHint } from "./primitives";
import { useAdminSession } from "./session";
import { BrandLogo } from "./BrandLogo";
import { SettingsShell } from "./SettingsShell";

/**
 * Settings.
 *
 * The vault is the app, so it is the first row and the way back; Ente Cloud is
 * an optional, advanced entry underneath it. Nothing here is a chooser: signing
 * in already lands on the vault, and this screen only exists to reach the
 * maintenance corners (sources, export, about, sign out).
 */
const WelcomePage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <SettingsShell title={t("aw_welcome_title")} backTo="/vault">
            <Stack
                direction="row"
                sx={{ gap: 1.5, alignItems: "center", flexWrap: "wrap" }}
            >
                <BrandLogo size={44} />
                <Stack sx={{ gap: 0.25 }}>
