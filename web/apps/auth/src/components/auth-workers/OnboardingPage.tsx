import { ArrowRight01Icon, DatabaseSyncIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Stack, Typography } from "@mui/material";
import { t } from "i18next";
import { useRouter } from "next/router";
import React from "react";
import { DataSourceIcon } from "./DataSourceIdentity";
import { fontSize } from "./design";
import { backTargetFor } from "./navigation";
import { useAdminSession } from "./session";
import {
    AppButton,
    Card,
    InfoHint,
    ListRow,
    PageShell,
} from "./ui";

/**
 * The guide at `/welcome?guide=1`.
 *
 * It is not a step between signing in and the codes: signing in lands on the
 * code list, and this page is only reached deliberately (or by an old link) and
 * explains in one screen where codes come from. Every row leaves either for the
 * home list or for the data source screen, never for settings, so the reader is
 * never parked in a hub with nothing to do.
 */
const OnboardingPage: React.FC = () => {
    const router = useRouter();
    const { state } = useAdminSession();

    if (state.status != "signed-in") return <></>;

    return (
        <PageShell
            title={t("aw_onboarding_title")}
            subtitle={t("aw_onboarding_subtitle")}
            backTo={backTargetFor("/welcome")}
        >
            <Card variant="plain">
                <ListRow
                    last
                    leading={<DataSourceIcon source="ente" />}
                    title={t("aw_entry_ente_title")}
                    description={t("aw_entry_ente_body")}
                    end={<InfoHint text={t("aw_entry_ente_hint")} />}
                    actions={
                        <AppButton
                            label={t("aw_entry_ente_action")}
                            size="row"
                            endIcon={ArrowRight01Icon}
                            onClick={() => void router.push("/data-sources")}
                        />
                    }
                />
            </Card>

            <Card>
                <Stack
                    direction="row"
                    sx={{ gap: 1.25, alignItems: "flex-start" }}
                >
                    <Stack
                        aria-hidden
                        sx={{
                            display: "flex",
                            color: "text.faint",
                            flexShrink: 0,
                            mt: "1px",
                        }}
                    >
                        <HugeiconsIcon
                            icon={DatabaseSyncIcon}
                            size={18}
                            strokeWidth={1.8}
                        />
                    </Stack>
                    <Typography
                        component="p"
                        sx={{
                            m: 0,
                            fontSize: fontSize.body,
                            fontWeight: 500,
                            lineHeight: "19px",
                            color: "text.muted",
                            textWrap: "pretty",
                        }}
                    >
                        {t("aw_onboarding_footnote")}
                    </Typography>
                </Stack>
            </Card>
        </PageShell>
    );
};

export default OnboardingPage;
