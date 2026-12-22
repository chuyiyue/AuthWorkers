import type { DataHealth } from "@/services/auth-workers/sync/data-health";
import { dryRunDataHealth } from "@/services/auth-workers/vault/vault-session";
import { Stack, Typography } from "@mui/material";
import { t } from "i18next";
import { useState } from "react";
import { AppButton, Card, Chip, SectionHeader } from "./ui";

function download(report: DataHealth) {
    const url = URL.createObjectURL(
        new Blob([JSON.stringify(report, null, 2)], {
            type: "application/json",
        }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "data-health.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Summary({ summary }: { summary: DataHealth["kv"] }) {
    return (
        <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", gap: 0.75 }}>
            {(["total", "trashed", "duplicates", "extra"] as const).map(
                (key) => (
                    <Chip
                        key={key}
                        label={t(`aw_health_${key}`, { count: summary[key] })}
                    />
                ),
            )}
        </Stack>
    );
}

function Groups({ groups }: { groups: DataHealth["kv"]["groups"] }) {
    return groups.map((group, index) => (
        <Stack
            key={index}
            sx={{ borderTop: 1, borderColor: "divider", pt: 1, gap: 0.75 }}
        >
            <Typography component="h4" sx={{ fontSize: 14, fontWeight: 700 }}>
                {[group.issuer, group.account].filter(Boolean).join(" · ")} ·{" "}
                {group.rows.length}
            </Typography>
            {group.rows.map((row, rowIndex) => (
                <Stack
                    key={rowIndex}
                    direction="row"
                    useFlexGap
                    sx={{ alignItems: "center", flexWrap: "wrap", gap: 0.75 }}
                >
                    <Typography sx={{ fontSize: 12 }}>
                        {row.sourceId} · {row.id}
                    </Typography>
                    <Chip
                        label={t(
                            row.trashed
                                ? "aw_health_trash"
                                : "aw_health_active",
                        )}
                    />
                    <Chip label={t(`aw_health_${row.advice}`)} />
                </Stack>
            ))}
        </Stack>
    ));
}

export function DataHealthSection({
    check = dryRunDataHealth,
}: {
    check?: () => Promise<DataHealth>;
}) {
    const [report, setReport] = useState<DataHealth>();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    async function run() {
        setBusy(true);
        setReport(undefined);
        setFailed(false);
        try {
            setReport(await check());
        } catch {
            setFailed(true);
        } finally {
            setBusy(false);
        }
    }

    // Before anything runs the card is one line: the read-only mark and the
    // check, side by side. The report's own space opens when there is a report
    // to fill it, so an unchecked card is a row and not an empty panel.
    const empty = !report && !failed;

    return (
        <Stack component="section" sx={{ minWidth: 0, gap: 1 }}>
            <SectionHeader title={t("aw_health_title")} />
            <Card variant={empty ? "plain" : "padded"}>
                <Stack
                    sx={
                        empty
                            ? {
                                  px: { xs: 1.5, sm: 2 },
                                  py: 1.1,
                                  flexDirection: "row",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 1,
                                  minWidth: 0,
                              }
                            : {
                                  px: { xs: 1.5, sm: 2 },
                                  py: 1.5,
                                  gap: 1.5,
                                  overflowWrap: "anywhere",
                                  minWidth: 0,
                              }
                    }
                >
                    <Stack
                        direction="row"
                        useFlexGap
                        sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
                    >
                        <Chip label={t("aw_health_readonly")} />
                        {empty && (
                            <AppButton
                                size="row"
                                busy={busy}
                                disabled={busy}
                                label={t("aw_health_check")}
                                onClick={() => void run()}
                            />
                        )}
                    </Stack>
                    {!empty && (
                        <Stack
                            direction="row"
                            useFlexGap
                            sx={{
                                gap: 0.5,
                                alignItems: "center",
                                justifyContent: "flex-end",
                                flexWrap: "wrap",
                            }}
                        >
                            <AppButton
                                size="row"
                                busy={busy}
                                disabled={busy}
                                label={t("aw_health_check")}
                                onClick={() => void run()}
                            />
                            {report && (
                                <AppButton
                                    size="row"
                                    label={t("aw_health_download")}
                                    onClick={() => download(report)}
                                />
                            )}
                            {failed && <Chip label={t("aw_health_error")} />}
                        </Stack>
                    )}
                    {report && (
                        <>
                            <Typography
                                component="h3"
                                sx={{ fontSize: 14, fontWeight: 700 }}
                            >
                                KV
                            </Typography>
                            <Summary summary={report.kv} />
                            {report.ente.map((source) => (
                                <Stack key={source.sourceId} sx={{ gap: 0.75 }}>
                                    <Typography
                                        component="h3"
                                        sx={{ fontSize: 14, fontWeight: 700 }}
                                    >
                                        Ente · {source.name}
                                    </Typography>
                                    <div>
                                        <Chip
                                            label={t(
                                                `aw_health_${source.status}`,
                                            )}
                                        />
                                    </div>
                                    {"summary" in source && (
                                        <>
                                            <Summary summary={source.summary} />
                                            <Stack
                                                direction="row"
                                                useFlexGap
                                                sx={{
                                                    flexWrap: "wrap",
                                                    gap: 0.75,
                                                }}
                                            >
                                                {(
                                                    [
                                                        "kvMany",
                                                        "enteMany",
                                                        "bothMany",
                                                        "one",
                                                    ] as const
                                                ).map((key) => (
                                                    <Chip
                                                        key={key}
                                                        label={t(
                                                            `aw_health_${key}`,
                                                            {
                                                                count: source
                                                                    .cross[key],
                                                            },
                                                        )}
                                                    />
                                                ))}
                                                {source.unreadable > 0 && (
                                                    <Chip
                                                        label={t(
                                                            "aw_health_unreadable",
                                                            {
                                                                count: source.unreadable,
                                                            },
                                                        )}
                                                    />
                                                )}
                                            </Stack>
                                        </>
                                    )}
                                </Stack>
                            ))}
                            {report.kv.groups.length > 0 && (
                                <>
                                    <Typography
                                        component="h3"
                                        sx={{ fontSize: 14, fontWeight: 700 }}
                                    >
                                        KV · {t("aw_health_groups")}
                                    </Typography>
                                    <Groups groups={report.kv.groups} />
                                </>
                            )}
                            {report.ente.map(
                                (source) =>
                                    "summary" in source &&
                                    source.summary.groups.length > 0 && (
                                        <Stack
                                            key={source.sourceId}
                                            sx={{ gap: 1 }}
                                        >
                                            <Typography
                                                component="h3"
                                                sx={{
                                                    fontSize: 14,
                                                    fontWeight: 700,
                                                }}
                                            >
                                                Ente · {source.name} ·{" "}
                                                {t("aw_health_groups")}
                                            </Typography>
                                            <Groups
                                                groups={source.summary.groups}
                                            />
                                        </Stack>
                                    ),
                            )}
                        </>
                    )}
                </Stack>
            </Card>
        </Stack>
    );
}
