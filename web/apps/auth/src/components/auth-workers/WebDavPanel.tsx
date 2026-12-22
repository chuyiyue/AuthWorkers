import {
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import { webDavCollectionUrl } from "../../services/auth-workers/export/webdav";
import {
    refreshUiSettings,
    saveUiSettings,
} from "../../services/auth-workers/vault/ui-session";
import {
    normalizeWebDavSettings,
    type WebDavResult,
    type WebDavSettings,
} from "../../services/auth-workers/vault/ui-settings";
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
import { AppButton, Card, SectionHeader } from "./ui";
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
    vaultReady: boolean;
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
}> = ({ entries, draft, lastFile, blockedReason, onUploaded, vaultReady }) => {
    const [target, setTarget] = useState<WebDavSettings>();
    const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">(
        "loading",
    );
    const [dialog, setDialog] = useState<"edit" | "download" | "upload">();
    const [uploadStatus, setUploadStatus] = useState<ActionStatus>({
        state: "idle",
    });
    const [downloadStatus, setDownloadStatus] = useState<ActionStatus>({
        state: "idle",
    });
    const [resultSaveFailed, setResultSaveFailed] = useState(false);

    const load = useCallback(async () => {
        setLoadState("loading");
        try {
            setTarget((await refreshUiSettings()).webDav);
            setLoadState("ready");
        } catch {
            setLoadState("failed");
        }
    }, []);

    useEffect(() => {
        if (vaultReady) void load();
    }, [load, vaultReady]);

    const record = useCallback(
        async (
            operation: "upload" | "download",
            status: Extract<ActionStatus, { state: "success" | "failed" }>,
        ) => {
            const setStatus =
                operation === "upload" ? setUploadStatus : setDownloadStatus;
            const result = { at: Date.now(), ok: status.state === "success" };
            setResultSaveFailed(false);
            try {
                const saved = await saveUiSettings(({ webDav: current }) => {
                    if (
                        !target ||
                        !current ||
                        current.url !== target.url ||
                        current.username !== target.username ||
                        current.password !== target.password ||
                        (current[operation]?.at ?? 0) > result.at
                    )
                        return;
                    return { webDav: { ...current, [operation]: result } };
                });
                setTarget(saved.webDav);
            } catch {
                setResultSaveFailed(true);
                setTarget(
                    (current) => current && { ...current, [operation]: result },
                );
            } finally {
                setStatus(status);
            }
        },
        [target],
    );

    /**
     * Why an upload would have to build its own file and cannot: the same
     * reasons the export button shows, minus the ones the WebDAV panel answers
     * itself (it has its own target fields).
     */
    const blockedExportReason = () => {
        if (isPlaintextFormat(draft.format) && !draft.acknowledgePlaintext)
            return t("aw_export_confirm_needed");
        if (
            !draft.acknowledgePartitionLoss &&
            losesPartition(draft.format, entries)
        )
            return t("aw_export_confirm_needed");
        return undefined;
    };

    const upload = (backupPassword: string) => {
        if (!target) return;
        setDialog(undefined);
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
                        scopedFormat(draft.format, backupPassword, {
                            plaintext: draft.acknowledgePlaintext,
                            partitionLoss:
                                draft.acknowledgePartitionLoss ||
                                losesPartition(draft.format, entries),
                        }),
                    ));
                const name = await uploadWebDavBackup(target, file);
                await record("upload", {
                    state: "success",
                    message: t("aw_webdav_upload_success", { filename: name }),
                });
                onUploaded?.();
            } catch (error) {
                await record("upload", {
                    state: "failed",
                    message: `${t("aw_webdav_upload_failed")}: ${failureMessage(
                        error,
                        t("aw_webdav_upload_failed"),
                    )} (${t("aw_webdav_cors_failure")})`,
                });
            }
        })();
    };

    const fetchAndPreview = (filename: string, restorePassword: string) => {
        if (!target) return;
        setDialog(undefined);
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
                await record("download", {
                    state: "success",
                    message: `${t("aw_webdav_download_success", {
                        filename: filename.trim(),
                    })} · ${t("aw_restore_summary_additions")} ${plan.plan.additions.length} · ${t(
                        "aw_restore_summary_conflicts",
                    )} ${plan.plan.conflicts.length}`,
                });
            } catch (error) {
                await record("download", {
                    state: "failed",
                    message: `${t("aw_webdav_download_failed")}: ${failureMessage(
                        error,
                        t("aw_webdav_download_failed"),
                    )} (${t("aw_webdav_cors_failure")})`,
                });
            }
        })();
    };

    const busy =
        uploadStatus.state === "working" || downloadStatus.state === "working";
    const ready = vaultReady && loadState === "ready";
    const targetBlock =
        ready && target ? undefined : t("aw_webdav_needs_target");
    const needsUploadPassword = !lastFile && needsPassword(draft.format);
    const uploadBlock =
        targetBlock ??
        (!entries.length
            ? t("aw_export_selection_empty")
            : lastFile
              ? undefined
              : ((needsUploadPassword ? undefined : blockedReason) ??
                blockedExportReason()));

    return (
        <Card>
            <Stack sx={{ gap: 1.5 }}>
                <SectionHeader title={t("aw_webdav_title")} />
                <Stack
                    direction="row"
                    sx={{ alignItems: "center", gap: 1, flexWrap: "wrap" }}
                >
                    <Chip
                        size="small"
                        label={t(
                            loadState === "failed"
                                ? "aw_webdav_settings_unavailable"
                                : !ready
                                  ? "aw_export_loading"
                                  : target
                                    ? "aw_webdav_configured"
                                    : "aw_webdav_unconfigured",
                        )}
                        color={ready && target ? "success" : "default"}
                    />
                    {ready && target && (
                        <Typography
                            sx={{
                                typography: "small",
                                overflowWrap: "anywhere",
                                minWidth: 0,
                            }}
                        >
                            {webDavCollectionUrl(target.url).origin}
                        </Typography>
                    )}
                    {ready && (
                        <AppButton
                            size="row"
                            label={t(
                                target ? "aw_webdav_edit" : "aw_webdav_configure",
                            )}
                            disabled={busy}
                            onClick={() => setDialog("edit")}
                        />
                    )}
                    {vaultReady && loadState === "failed" && (
                        <AppButton
                            size="row"
                            label={t("aw_retry")}
                            onClick={() => void load()}
                        />
                    )}
                </Stack>
                <Divider />
                <TransferResult
                    label={t("aw_webdav_last_upload")}
                    result={target?.upload}
                />
                <ActionStatusLine status={uploadStatus} />
                <TransferResult
                    label={t("aw_webdav_last_download")}
                    result={target?.download}
                />
                <ActionStatusLine status={downloadStatus} />
                {resultSaveFailed && (
                    <ActionStatusLine
                        status={{
                            state: "failed",
                            message: t("aw_webdav_save_failed"),
                        }}
                    />
                )}
                <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
                    <ActionButton
                        label={t("aw_webdav_upload")}
                        status={uploadStatus}
                        disabled={busy}
                        blockedReason={uploadBlock}
                        onClick={() =>
                            needsUploadPassword
                                ? setDialog("upload")
                                : upload(draft.password)
                        }
                    />
                    <ActionButton
                        label={t("aw_webdav_download")}
                        status={downloadStatus}
                        disabled={busy}
                        blockedReason={targetBlock}
                        onClick={() => setDialog("download")}
                    />
                </Stack>
            </Stack>
            {dialog === "edit" && (
                <TargetDialog
                    target={target}
                    onClose={() => setDialog(undefined)}
                    onSave={(saved) => {
                        setTarget(saved);
                        setUploadStatus({ state: "idle" });
                        setDownloadStatus({ state: "idle" });
                        setResultSaveFailed(false);
                        setDialog(undefined);
                    }}
                />
            )}
            {dialog === "upload" && (
                <UploadDialog
                    onClose={() => setDialog(undefined)}
                    onUpload={upload}
                />
            )}
            {dialog === "download" && (
                <DownloadDialog
                    onClose={() => setDialog(undefined)}
                    onDownload={fetchAndPreview}
                />
            )}
        </Card>
    );
};

const TransferResult: React.FC<{ label: string; result?: WebDavResult }> = ({
    label,
    result,
}) => (
    <Stack
        direction="row"
        sx={{ alignItems: "center", gap: 1, flexWrap: "wrap" }}
    >
        <Typography sx={{ typography: "small" }}>{label}</Typography>
        {result && (
            <Typography
                component="time"
                dateTime={new Date(result.at).toISOString()}
                sx={{ typography: "mini", color: "text.muted" }}
            >
                {new Date(result.at).toLocaleString()}
            </Typography>
        )}
        <Chip
            size="small"
            color={result ? (result.ok ? "success" : "error") : "default"}
            label={t(
                result
                    ? result.ok
                        ? "aw_webdav_result_ok"
                        : "aw_webdav_result_failed"
                    : "aw_webdav_no_result",
            )}
        />
    </Stack>
);

const TargetDialog: React.FC<{
    target?: WebDavSettings;
    onClose: () => void;
    onSave: (target: WebDavSettings | undefined) => void;
}> = ({ target, onClose, onSave }) => {
    const [url, setUrl] = useState(target?.url ?? folderWebDavUrl);
    const [username, setUsername] = useState(target?.username ?? "");
    const [password, setPassword] = useState(target?.password ?? "");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string>();

    const save = async () => {
        const next = normalizeWebDavSettings({
            url: url.trim(),
            username,
            password,
        });
        if (!next) {
            setError(t("aw_webdav_invalid_target"));
            return;
        }
        setSaving(true);
        setError(undefined);
        try {
            const saved = await saveUiSettings(({ webDav: current }) =>
                current?.url === next.url &&
                current.username === next.username &&
                current.password === next.password
                    ? undefined
                    : { webDav: next },
            );
            onSave(saved.webDav);
        } catch {
            setError(t("aw_webdav_save_failed"));
            setSaving(false);
        }
    };

    return (
        <Dialog
            open
            fullWidth
            maxWidth="xs"
            onClose={saving ? undefined : onClose}
            aria-labelledby="webdav-edit-title"
        >
            <DialogTitle id="webdav-edit-title">
                {t("aw_webdav_configure")}
            </DialogTitle>
            <DialogContent>
                <Stack sx={{ gap: 1.5 }}>
                    <TextField
                        id="webdav-url"
                        label={t("aw_webdav_url_label")}
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        fullWidth
                        slotProps={{
                            htmlInput: { spellCheck: false, maxLength: 2048 },
                        }}
                    />
                    <TextField
                        id="webdav-username"
                        label={t("aw_webdav_username_label")}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        fullWidth
                        slotProps={{
                            htmlInput: {
                                autoComplete: "username",
                                spellCheck: false,
                                maxLength: 256,
                            },
                        }}
                    />
                    <PasswordField
                        id="webdav-password"
                        label={t("aw_webdav_password_label")}
                        value={password}
                        onChange={setPassword}
                    />
                    {error && (
                        <ActionStatusLine
                            status={{ state: "failed", message: error }}
                        />
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <AppButton
                    label={t("aw_mcp_cancel")}
                    disabled={saving}
                    onClick={onClose}
                />
                <AppButton
                    label={t("aw_mcp_save")}
                    busy={saving}
                    disabled={!url.trim() || !username || !password}
                    onClick={() => void save()}
                />
            </DialogActions>
        </Dialog>
    );
};

const UploadDialog: React.FC<{
    onClose: () => void;
    onUpload: (password: string) => void;
}> = ({ onClose, onUpload }) => {
    const [password, setPassword] = useState("");
    const [repeat, setRepeat] = useState("");
    return (
        <Dialog
            open
            fullWidth
            maxWidth="xs"
            onClose={onClose}
            aria-labelledby="webdav-upload-title"
        >
            <DialogTitle id="webdav-upload-title">
                {t("aw_webdav_upload")}
            </DialogTitle>
            <DialogContent>
                <Stack sx={{ gap: 1.5 }}>
                    <PasswordField
                        id="webdav-backup-password"
                        label={t("aw_backup_password_label")}
                        value={password}
                        onChange={setPassword}
                    />
                    <PasswordField
                        id="webdav-backup-repeat"
                        label={t("aw_backup_password_repeat_label")}
                        value={repeat}
                        onChange={setRepeat}
                    />
                </Stack>
            </DialogContent>
            <DialogActions>
                <AppButton label={t("aw_mcp_cancel")} onClick={onClose} />
                <AppButton
                    label={t("aw_webdav_upload")}
                    disabled={!password || password !== repeat}
                    onClick={() => onUpload(password)}
                />
            </DialogActions>
        </Dialog>
    );
};

const DownloadDialog: React.FC<{
    onClose: () => void;
    onDownload: (filename: string, password: string) => void;
}> = ({ onClose, onDownload }) => {
    const [filename, setFilename] = useState(
        () => `auth-workers-webdav-${backupFilenameSuffix()}.authbackup`,
    );
    const [password, setPassword] = useState("");
    return (
        <Dialog
            open
            fullWidth
            maxWidth="xs"
            onClose={onClose}
            aria-labelledby="webdav-download-title"
        >
            <DialogTitle id="webdav-download-title">
                {t("aw_webdav_download")}
            </DialogTitle>
            <DialogContent>
                <Stack sx={{ gap: 1.5 }}>
                    <TextField
                        id="webdav-filename"
                        label={t("aw_webdav_filename_label")}
                        value={filename}
                        onChange={(e) => setFilename(e.target.value)}
                        fullWidth
                        slotProps={{ htmlInput: { spellCheck: false } }}
                    />
                    <PasswordField
                        id="webdav-restore-password"
                        label={t("aw_restore_password_label")}
                        value={password}
                        onChange={setPassword}
                    />
                </Stack>
            </DialogContent>
            <DialogActions>
                <AppButton label={t("aw_mcp_cancel")} onClick={onClose} />
                <AppButton
                    label={t("aw_webdav_download")}
                    disabled={!filename.trim()}
                    onClick={() => onDownload(filename, password)}
                />
            </DialogActions>
        </Dialog>
    );
};

const scopeOf = (entries: readonly ExportEntry[]) => ({
    kind: "sources" as const,
    sourceIds: [...new Set(entries.map((e) => e.sourceId ?? localSourceId))],
});
