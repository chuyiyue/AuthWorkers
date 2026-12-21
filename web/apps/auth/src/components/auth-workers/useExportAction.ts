import { t } from "i18next";
import { useCallback, useMemo, useState } from "react";
import type {
    ExportEntry,
    ExportFile,
} from "../../services/auth-workers/export/types";
import {
    createScopedBackup,
    localSourceId,
} from "../../services/auth-workers/export/types";
import { downloadExportFile } from "./export-download";
import {
    exportCapabilitiesFrom,
    exportFormatOptions,
    failureMessage,
    formatDisabledReason,
    formatLabelKey,
    loadCrossOriginPasskeyEnabled,
    scopedFormat,
    type ExportCapabilities,
    type ExportFormatID,
    type FormatOption,
} from "./export-formats";
import type { ExportSourceReading } from "./export-sources";
import type { ActionStatus } from "./ExportControls";
import { minBackupPasswordLength } from "./password-strength";
import { useEffect } from "react";

/**
 * Reader for the Worker's `/config` capability snapshot.
 *
 * The export page is the only screen that needs the flags today, so the request
 * lives here rather than in a shared client. A deployment that does not answer
 * the route yields `undefined`, and `exportCapabilitiesFrom` treats that as
 * "every flag off": a gated row with a reason, never an enabled control whose
 * core path is unverified.
 */
const loadCapabilities = async (): Promise<ExportCapabilities> => {
    try {
        const response = await fetch("/api/v1/config", {
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
        });
        if (!response.ok) return exportCapabilitiesFrom(undefined);
        const body: unknown = await response.json();
        const data = (body as { data?: unknown } | undefined)?.data as
            | {
                  capabilities?: Record<
                      string,
                      { enabled?: boolean; enableWhen?: string }
                  >;
              }
            | undefined;
        return exportCapabilitiesFrom(data?.capabilities);
    } catch {
        // A blocked or offline `/config` is not worth an error banner: the
        // result is the same as an unknown flag, and the page still works.
        return exportCapabilitiesFrom(undefined);
    }
};

export interface ExportDraft {
    scopeKind: "all" | "sources" | "selected";
    sourceIds: readonly string[];
    selectedIds: ReadonlySet<string>;
    format: ExportFormatID;
    password: string;
    repeat: string;
    acknowledgePlaintext: boolean;
    acknowledgePartitionLoss: boolean;
}

export const initialExportDraft: ExportDraft = {
    // The brief's default: everything, including trashed and unsynced entries.
    scopeKind: "all",
    sourceIds: [],
    selectedIds: new Set(),
    format: "authbackup",
    password: "",
    repeat: "",
    acknowledgePlaintext: false,
    acknowledgePartitionLoss: false,
};

/** Entries the current draft would export, in the order the list shows them. */
export const entriesForDraft = (
    readings: readonly ExportSourceReading[],
    draft: ExportDraft,
): ExportEntry[] => {
    if (draft.scopeKind == "all")
        return readings.flatMap((r) => [...r.entries]);
    if (draft.scopeKind == "sources") {
        return readings
            .filter((reading) => draft.sourceIds.includes(reading.sourceId))
            .flatMap((reading) => [...reading.entries]);
    }
    return readings
        .flatMap((reading) => [...reading.entries])
        .filter((entry) => draft.selectedIds.has(entry.id));
};

export const usesPassword = (format: ExportFormatID) =>
    format == "authbackup" || format == "ente-encrypted";

interface RunExportArgs {
    draft: ExportDraft;
    entries: readonly ExportEntry[];
    now?: Date;
}

/**
 * Builds the file the draft describes and hands it to the browser.
 *
 * The scope passed to the core is derived from the entries themselves rather
 * than from the draft's source checkboxes: for "chosen codes" the selection is
 * already an entry set, and re-deriving it here keeps one rule ("what the list
 * shows is what lands in the file") instead of two that can disagree.
 */
export const runExport = async ({
    draft,
    entries,
    now,
}: RunExportArgs): Promise<ExportFile> => {
    const sourceIds = [
        ...new Set(entries.map((e) => e.sourceId ?? localSourceId)),
    ];
    const scope =
        draft.scopeKind == "all" && sourceIds.length == 1
            ? ({ kind: "all" } as const)
            : ({ kind: "sources", sourceIds } as const);
    const file = await createScopedBackup(
        entries,
        scope,
        scopedFormat(draft.format, draft.password, {
            plaintext: draft.acknowledgePlaintext,
            partitionLoss: draft.acknowledgePartitionLoss,
        }),
        now,
    );
    return file;
};

export interface ExportActionState {
    status: ActionStatus;
    /** The file most recently built, kept so WebDAV can upload that exact file. */
    lastFile: ExportFile | undefined;
    run: () => void;
    reset: () => void;
}

interface UseExportActionArgs {
    draft: ExportDraft;
    entries: readonly ExportEntry[];
    onDone?: (file: ExportFile) => void;
}

/**
 * The export button's whole behaviour: validation the screen can explain,
 * one in-flight run at a time, a visible result, and the file kept in memory so
 * a follow-up upload sends the bytes the user just produced rather than
 * rebuilding a second, different file.
 */
export const useExportAction = ({
    draft,
    entries,
    onDone,
}: UseExportActionArgs): ExportActionState => {
    const [status, setStatus] = useState<ActionStatus>({ state: "idle" });
    const [lastFile, setLastFile] = useState<ExportFile>();

    const reset = useCallback(() => setStatus({ state: "idle" }), []);

    const run = useCallback(() => {
        setStatus({ state: "working" });
        void (async () => {
            if (!entries.length) {
                setStatus({
                    state: "failed",
                    message: t("aw_export_selection_empty"),
                });
                return;
            }
            try {
                const file = await runExport({ draft, entries });
                downloadExportFile(file);
                setLastFile(file);
                setStatus({
                    state: "success",
                    message: t("aw_export_run_success", {
                        filename: file.filename,
                        count: entries.length,
                    }),
                });
                onDone?.(file);
            } catch (error) {
                setStatus({
                    state: "failed",
                    message: `${t("aw_export_run_failed")}: ${failureMessage(
                        error,
                        t("aw_export_run_failed"),
                    )}`,
                });
            }
        })();
    }, [draft, entries, onDone]);

    return { status, lastFile, run, reset };
};

/**
 * Why the export cannot run yet, as a code the caller turns into a sentence.
 *
 * A code rather than a message because the same reason has to be worded for
 * the button, the checkbox and the WebDAV panel, and because a pure predicate
 * can be checked without an i18n instance. The order is the order of the steps:
 * format, selection, password, then the acknowledgements.
 */
export type ExportBlockCode =
    | "format-gated"
    | "nothing-selected"
    | "password-missing"
    | "password-mismatch"
    | "confirm-plaintext"
    | "confirm-partition-loss";

export const exportBlock = (
    draft: ExportDraft,
    entries: readonly ExportEntry[],
    capabilities: ExportCapabilities,
): ExportBlockCode | undefined => {
    const option = exportFormatOptions.find((o) => o.id == draft.format);
    if (option && formatDisabledReason(option, capabilities))
        return "format-gated";
    if (!entries.length) return "nothing-selected";
    if (usesPassword(draft.format)) {
        if (draft.password.length < minBackupPasswordLength)
            return "password-missing";
        if (draft.password !== draft.repeat) return "password-mismatch";
    }
    if (option?.plaintext && !draft.acknowledgePlaintext)
        return "confirm-plaintext";
    if (option?.portable && !draft.acknowledgePartitionLoss)
        return "confirm-partition-loss";
    return undefined;
};

/** The sentence for a block code, in the current locale. */
export const exportBlockMessage = (code: ExportBlockCode): string => {
    switch (code) {
        case "format-gated":
            return t("aw_export_format_gated_body");
        case "nothing-selected":
            return t("aw_export_selection_empty");
        case "password-missing":
            return t("aw_export_password_needed");
        case "password-mismatch":
            return t("aw_backup_password_mismatch");
        case "confirm-plaintext":
        case "confirm-partition-loss":
            return t("aw_export_confirm_needed");
    }
};

export interface ExportFormatRowView {
    option: FormatOption;
    label: string;
    disabledReason?: string;
}

/**
 * The format rows with their localized reasons resolved once per render, so
 * the picker and the blocked-reason check cannot disagree about which formats
 * are usable.
 */
export const useFormatRows = (capabilities: ExportCapabilities) =>
    useMemo(
        () =>
            exportFormatOptions.map((option) => ({
                option,
                label: t(formatLabelKey(option.id)),
                disabledReason: formatDisabledReason(option, capabilities)
                    ?.length
                    ? t("aw_export_format_awaiting")
                    : undefined,
            })),
        [capabilities],
    );

/**
 * Whether the passkey second factor may use the polling hand-off. Starts at
 * `false` until `/config` says otherwise, so the conservative screen paints
 * first instead of being swapped in later.
 */
export const useExportCapabilities = () => {
    const [enteCrossOriginPasskey, setEnteCrossOriginPasskey] = useState(false);
    useEffect(() => {
        void loadCrossOriginPasskeyEnabled().then(setEnteCrossOriginPasskey);
    }, []);
    return { enteCrossOriginPasskey };
};

export { loadCapabilities };
