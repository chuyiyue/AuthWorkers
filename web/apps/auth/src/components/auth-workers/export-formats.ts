import log from "ente-base/log";
import type {
    ExportEntry,
    PlaintextFormat,
    ScopedBackupFormat,
} from "../../services/auth-workers/export/types";
import { localSourceId } from "../../services/auth-workers/export/types";

/**
 * Which export and import formats this build can actually produce or read.
 *
 * Every plaintext format, the `.authbackup` container and the Ente v1
 * encrypted JSON have writers and readers in `services/auth-workers/export`, so
 * they are offered. One thing is not usable yet: the Ente official encrypted
 * JSON is gated by the Worker's `enteOfficialExport` capability flag, which is
 * still `false` (see `apps/worker/src/capabilities.ts`). Its row renders
 * disabled with the acceptance condition attached instead of pretending to
 * work.
 *
 * Aegis and 2FAS are read-only compatibility readers. They appear in the
 * restore path, marked experimental, and never as an export target.
 */
export interface ExportCapability {
    enabled: boolean;
    /** Why the control is disabled: the Worker's `enableWhen` sentence. */
    reason?: string;
}

export interface ExportCapabilities {
    enteOfficialExport: ExportCapability;
}

export type ExportFormatID = PlaintextFormat | "authbackup" | "ente-encrypted";

export interface FormatOption {
    id: ExportFormatID;
    /** Plaintext formats expose raw secrets; a backup does not. */
    plaintext: boolean;
    /** Drops the per-entry `sourceId` partition when exported or imported. */
    portable: boolean;
    /** Read or write support is not yet verified against a real client. */
    experimental: boolean;
    /** Names the capability flag that gates this option, if any. */
    capability?: "enteOfficialExport";
}

const formatOptions: readonly FormatOption[] = [
    { id: "ente-text", plaintext: true, portable: true, experimental: false },
    { id: "json", plaintext: true, portable: false, experimental: false },
    { id: "otpauth", plaintext: true, portable: true, experimental: false },
    { id: "csv", plaintext: true, portable: false, experimental: false },
    {
        id: "ente-encrypted",
        plaintext: false,
        portable: true,
        experimental: false,
        capability: "enteOfficialExport",
    },
    {
        id: "authbackup",
        plaintext: false,
        portable: false,
        experimental: false,
    },
];

/** Everything the picker may show, in display order, gated or not. */
export const exportFormatOptions = formatOptions;

/**
 * The glyph each format is drawn with. A format row is a card with an icon, so
 * the choice is readable at a glance instead of eight lines of text; `ui.tsx`
 * renders the glyph, this only names which one. Encrypted writers get a lock,
 * the portable ones the shape of what they write.
 */
export const formatIcons: Record<
    ExportFormatID,
    "text" | "json" | "link" | "csv" | "lock" | "archive"
> = {
    "ente-text": "text",
    json: "json",
    otpauth: "link",
    csv: "csv",
    "ente-encrypted": "lock",
    authbackup: "archive",
};

const optionFor = (id: ExportFormatID) =>
    formatOptions.find((option) => option.id == id);

export const formatPlaintext = (id: ExportFormatID) =>
    optionFor(id)?.plaintext ?? false;

export const formatPortable = (id: ExportFormatID) =>
    optionFor(id)?.portable ?? false;

/**
 * The i18n key stem for a format, e.g. `aw_export_format_authbackup`. The id is
 * snake-cased because two of the ids contain a hyphen and i18next's key syntax
 * would read that as a nesting separator.
 */
export const formatLabelKey = (id: ExportFormatID) =>
    `aw_export_format_${id.replaceAll("-", "_")}`;

/** Disabled row reason, or `undefined` when the format can be used now. */
export const formatDisabledReason = (
    option: FormatOption,
    capabilities: ExportCapabilities,
): string | undefined => {
    if (!option.capability) return undefined;
    const capability = capabilities[option.capability];
    return capability.enabled ? undefined : capability.reason;
};

const localEntry = (entry: ExportEntry) =>
    (entry.sourceId ?? localSourceId) === localSourceId;

/**
 * Whether a chosen format drops the per-entry source partition for this
 * selection. Returning a boolean instead of throwing keeps the confirmation
 * visible on the page, rather than letting the click fail after the user has
 * committed to it.
 */
export const losesPartition = (
    id: ExportFormatID,
    entries: readonly ExportEntry[],
) => formatPortable(id) && !entries.every(localEntry);

/**
 * Builds the argument the core expects for a chosen format. The plaintext
 * acknowledgement travels with the format so the core can refuse a caller that
 * forgot it, which is the point of the flag.
 */
export const scopedFormat = (
    id: ExportFormatID,
    password: string,
    confirmations: { plaintext: boolean; partitionLoss: boolean },
): ScopedBackupFormat => {
    const acknowledgePartitionLoss = confirmations.partitionLoss
        ? { acknowledgePartitionLoss: true as const }
        : {};
    switch (id) {
        case "authbackup":
            return { format: "authbackup", password };
        case "ente-encrypted":
            return {
                format: "ente-encrypted",
                password,
                ...acknowledgePartitionLoss,
            };
        default:
            return {
                format: id,
                acknowledgePlaintext: confirmations.plaintext,
                ...acknowledgePartitionLoss,
            };
    }
};

/**
 * Mirror of the core's file-name rule, used only to pre-fill the WebDAV file
 * name field before a file exists. An upload always sends the name the core
 * generated, so this can never drift into being the source of truth.
 */
export const backupFilenameSuffix = (now = new Date()) =>
    now.toISOString().replaceAll(":", "-");

/**
 * Reads the Worker's capability snapshot into the shape the picker uses. A
 * deployment whose Worker does not answer `/config` reports the flag as off,
 * which is the safe direction: a disabled row with a reason, never an enabled
 * control whose core path is unverified.
 */
export const exportCapabilitiesFrom = (
    flags:
        Record<string, { enabled?: boolean; enableWhen?: string }> | undefined,
): ExportCapabilities => {
    const flag = flags?.enteOfficialExport;
    return {
        enteOfficialExport: {
            enabled: !!flag?.enabled,
            reason: flag?.enableWhen,
        },
    };
};

/**
 * Turns a core or network failure into one sentence for the screen. The core's
 * messages are already user-facing; this only covers the cases where a thrown
 * value is not an `Error` and would otherwise render as nothing.
 */
export const failureMessage = (error: unknown, fallback: string): string => {
    if (error instanceof Error && error.message.trim()) return error.message;
    log.warn("Export action failed without a message", error);
    return fallback;
};

/**
 * Fetches the flags from the Worker. A blocked or offline `/config` reads the
 * same as an absent route on purpose: both mean "not proven", and both must
 * leave the gated row disabled rather than fail the page.
 */
export const loadExportCapabilities = async (): Promise<ExportCapabilities> => {
    try {
        const response = await fetch("/api/v1/config", {
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
        });
        if (!response.ok) return exportCapabilitiesFrom(undefined);
        const body = (await response.json()) as {
            data?: {
                capabilities?: Record<
                    string,
                    { enabled?: boolean; enableWhen?: string }
                >;
            };
        };
        return exportCapabilitiesFrom(body.data?.capabilities);
    } catch {
        return exportCapabilitiesFrom(undefined);
    }
};

/**
 * The Worker's `enteCrossOriginPasskey` flag, read on its own because the email
 * verification step needs it before any export screen exists.
 *
 * On: the passkey hand-off polls Ente Accounts rather than expecting a callback
 * on this origin. Off, or unreadable: the hand-off screen explains that the
 * callback is refused, which is where a deployment stands until the polling
 * branch has been accepted on a real account.
 */
export const loadCrossOriginPasskeyEnabled = async (): Promise<boolean> => {
    try {
        const response = await fetch("/api/v1/config", {
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
        });
        if (!response.ok) return false;
        const body = (await response.json()) as {
            data?: { capabilities?: Record<string, { enabled?: boolean }> };
        };
        return !!body.data?.capabilities?.enteCrossOriginPasskey?.enabled;
    } catch {
        return false;
    }
};

/** Whether the format needs a backup password before it can be written. */
export const needsPassword = (id: ExportFormatID) =>
    id == "authbackup" || id == "ente-encrypted";

/** Whether the format is plaintext, and so needs an explicit acknowledgement. */
export const isPlaintextFormat = (id: ExportFormatID) =>
    exportFormatOptions.find((option) => option.id == id)?.plaintext ?? false;
