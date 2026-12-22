import { Box, Stack, TextField, Typography } from "@mui/material";
import { t } from "i18next";
import React, { useCallback, useMemo, useState } from "react";
import type {
    ExportEntry,
    ExportFile,
} from "../../services/auth-workers/export/types";
import {
    createScopedBackup,
    downloadWebDavBackup,
    folderWebDavUrl,
    localSourceId,
    previewRestore,
    uploadWebDavBackup,
    type WebDavTarget,
} from "../../services/auth-workers/export/types";
import {
    ActionButton,
    ActionStatusLine,
    PasswordField,
    type ActionStatus,
} from "./ExportControls";
import {
    backupFilenameSuffix,
    failureMessage,
    isPlaintextFormat,
    losesPartition,
    needsPassword,
    scopedFormat,
} from "./export-formats";
import { Card, SectionHeader } from "./ui";
import type { ExportDraft } from "./useExportAction";

/**
 * Manual WebDAV backup and restore.
 *
 * The client half is the core's: `uploadWebDavBackup` and
 * `downloadWebDavBackup` speak HTTPS Basic with TLS, one request at a time,
 * 10-second timeouts and a bounded retry set. What this panel adds is the part
 * the core cannot do: telling the user what actually happened.
 *
 * A failure from `fetch` covers CORS, a blocked redirect, a timeout and a dead
 * network; the core already words it that way, and the panel keeps that wording
 * and nothing more optimistic. There is no success message unless the upload
 * resolved, and no retry that could hide a 412 behind a second PUT.
 */
export const WebDavPanel: React.FC<{
    entries: readonly ExportEntry[];
    draft: ExportDraft;
    lastFile: ExportFile | undefined;
    /**
     * Why the file to upload cannot be built yet, when the page already knows:
     * the cloud sync screen reads the same draft the backup form does, so its
     * answers take precedence over this panel's own checks.
     */
    blockedReason?: string;
    /** Runs after a successful upload, so the page can re-read the sources. */
    onUploaded?: () => void;
}> = ({ entries, draft, lastFile, blockedReason, onUploaded }) => {
    const [url, setUrl] = useState(folderWebDavUrl);
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [filename, setFilename] = useState(
        () => `auth-workers-webdav-${backupFilenameSuffix()}.authbackup`,
    );
    const [uploadStatus, setUploadStatus] = useState<ActionStatus>({
        state: "idle",
    });
    const [downloadStatus, setDownloadStatus] = useState<ActionStatus>({
        state: "idle",
    });
    const [restorePassword, setRestorePassword] = useState("");

    /**
     * Why an upload would have to build its own file and cannot: the same
     * reasons the export button shows, minus the ones the WebDAV panel answers
     * itself (it has its own target fields).
     */
    const blockedExportReason = () => {
        if (needsPassword(draft.format)) {
            if (!draft.password || draft.password !== draft.repeat)
                return draft.password
                    ? t("aw_backup_password_mismatch")
                    : t("aw_export_password_needed");
        }
        if (isPlaintextFormat(draft.format) && !draft.acknowledgePlaintext)
            return t("aw_export_confirm_needed");
        if (
            !draft.acknowledgePartitionLoss &&
            losesPartition(draft.format, entries)
        )
            return t("aw_export_confirm_needed");
        return undefined;
    };

    const target = useMemo<WebDavTarget | undefined>(
        () =>
            url.trim() && username && password
                ? { url: url.trim(), username, password }
                : undefined,
        [url, username, password],
    );

    const upload = useCallback(() => {
        if (!target) return;
        setUploadStatus({ state: "working" });
        void (async () => {
            try {
                // Upload the file the export section just built, so the remote
                // copy is byte for byte what the user saw downloaded. When no
                // export has run yet, build the same selection with the same
                // format first: the target must never receive a second, subtly
                // different file from a different code path.
                const file =
                    lastFile ??
                    (await createScopedBackup(
                        entries,
                        scopeOf(entries),
                        scopedFormat(draft.format, draft.password, {
                            plaintext: draft.acknowledgePlaintext,
                            partitionLoss:
                                draft.acknowledgePartitionLoss ||
                                losesPartition(draft.format, entries),
                        }),
                    ));
                const name = await uploadWebDavBackup(target, file);
                setUploadStatus({
                    state: "success",
                    message: t("aw_webdav_upload_success", { filename: name }),
                });
                onUploaded?.();
            } catch (error) {
                setUploadStatus({
                    state: "failed",
                    message: `${t("aw_webdav_upload_failed")}: ${failureMessage(
                        error,
                        t("aw_webdav_upload_failed"),
                    )} (${t("aw_webdav_cors_failure")})`,
                });
            }
        })();
    }, [draft, entries, lastFile, onUploaded, target]);

    const fetchAndPreview = useCallback(() => {
        if (!target) return;
        setDownloadStatus({ state: "working" });
        void (async () => {
            try {
                const content = await downloadWebDavBackup(
                    target,
                    filename.trim(),
                );
                const plan = await previewRestore(content, entries, {
                    password: restorePassword || undefined,
                });
                setDownloadStatus({
                    state: "success",
                    message: `${t("aw_webdav_download_success", {
                        filename: filename.trim(),
                    })} · ${t("aw_restore_summary_additions")} ${plan.plan.additions.length} · ${t(
                        "aw_restore_summary_conflicts",
                    )} ${plan.plan.conflicts.length}`,
                });
            } catch (error) {
                setDownloadStatus({
                    state: "failed",
                    message: `${t("aw_webdav_download_failed")}: ${failureMessage(
                        error,
                        t("aw_webdav_download_failed"),
                    )} (${t("aw_webdav_cors_failure")})`,
                });
            }
        })();
    }, [entries, filename, restorePassword, target]);

    return (
        <Card>
            <Stack sx={{ gap: 1.5 }}>
                <SectionHeader title={t("aw_webdav_title")} />
                <Stack sx={{ gap: 1 }}>
                    <TextField
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        id="webdav-url"
                        label={t("aw_webdav_url_label")}
                        placeholder={t("aw_webdav_url_placeholder")}
                        size="small"
                        fullWidth
                        slotProps={{
                            inputLabel: { shrink: true },
                            htmlInput: {
                                spellCheck: false,
                                autoComplete: "off",
                            },
                        }}
                        sx={fieldSx}
                    />
                    <Stack
                        direction={{ xs: "column", sm: "row" }}
                        sx={{ gap: 1 }}
                    >
                        <TextField
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            id="webdav-username"
                            label={t("aw_webdav_username_label")}
                            size="small"
                            fullWidth
                            slotProps={{
                                inputLabel: { shrink: true },
                                htmlInput: {
                                    autoComplete: "username",
                                    spellCheck: false,
                                },
                            }}
                            sx={fieldSx}
                        />
                        <PasswordField
                            id="webdav-password"
                            value={password}
                            onChange={setPassword}
                            label={t("aw_webdav_password_label")}
                            autoComplete="off"
                        />
                    </Stack>
                </Stack>

                <Stack sx={{ gap: 1 }}>
                    <Typography sx={{ typography: "small", fontWeight: "medium" }}>
                        {t("aw_webdav_upload")}
                    </Typography>
                    <Typography
                        sx={{
                            typography: "mini",
                            color: "text.muted",
                            overflowWrap: "anywhere",
                        }}
                    >
                        {lastFile ? lastFile.filename : null}
                    </Typography>
                    <Stack
                        direction="row"
                        sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
                    >
                        <ActionButton
                            label={t("aw_webdav_upload")}
                            status={uploadStatus}
                            onClick={upload}
                            blockedReason={
                                !target
                                    ? t("aw_webdav_needs_target")
                                    : !entries.length
                                      ? t("aw_export_selection_empty")
                                      : !lastFile
                                        ? (blockedReason ??
                                          blockedExportReason())
                                        : undefined
                            }
                        />
                    </Stack>
                    <ActionStatusLine status={uploadStatus} />
                </Stack>

                <Box sx={{ height: "1px", backgroundColor: "stroke.faint" }} />

                <Stack sx={{ gap: 1 }}>
                    <Typography sx={{ typography: "small", fontWeight: "medium" }}>
                        {t("aw_webdav_download")}
                    </Typography>
                    <Stack
                        direction={{ xs: "column", sm: "row" }}
                        sx={{ gap: 1 }}
                    >
                        <TextField
                            value={filename}
                            onChange={(e) => setFilename(e.target.value)}
                            id="webdav-filename"
                            label={t("aw_webdav_filename_label")}
                            size="small"
                            fullWidth
                            slotProps={{
                                inputLabel: { shrink: true },
                                htmlInput: {
                                    spellCheck: false,
                                    autoComplete: "off",
                                },
                            }}
                            sx={fieldSx}
                        />
                        <PasswordField
                            id="webdav-restore-password"
                            value={restorePassword}
                            onChange={setRestorePassword}
                            label={t("aw_restore_password_label")}
                            autoComplete="off"
                        />
                    </Stack>
                    <Stack
                        direction="row"
                        sx={{ gap: 1, alignItems: "center", flexWrap: "wrap" }}
                    >
                        <ActionButton
                            label={t("aw_webdav_download")}
                            status={downloadStatus}
                            onClick={fetchAndPreview}
                            blockedReason={
                                !target
                                    ? t("aw_webdav_needs_target")
                                    : !filename.trim()
                                      ? t("aw_webdav_filename_label")
                                      : undefined
                            }
                        />
                    </Stack>
                    <ActionStatusLine status={downloadStatus} />
                </Stack>
            </Stack>
        </Card>
    );
};

/**
 * The core's scope for an exact entry set: a source list cannot express "these
 * nine of twelve codes", so the partition is derived from the entries and the
 * entry list is what actually gets backed up.
 */
const scopeOf = (entries: readonly ExportEntry[]) => ({
    kind: "sources" as const,
    sourceIds: [...new Set(entries.map((e) => e.sourceId ?? localSourceId))],
});

const fieldSx = {
    "& .MuiFormHelperText-root": {
        mx: 0,
        mt: 0.5,
        typography: "mini",
        fontWeight: 500,
        lineHeight: "16px",
    },
};
