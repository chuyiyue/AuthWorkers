import {
    Alert02Icon,
    InformationCircleIcon,
    Tick02Icon,
    ViewIcon,
    ViewOffIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    CircularProgress,
    LinearProgress,
    Stack,
    TextField,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useMemo, useState } from "react";
import {
    islandControlDark,
    islandControlLight,
    islandSurfaceLight,
} from "../AuthLayout";
import type { ExportFormatID, FormatOption } from "./export-formats";
import { formatLabelKey } from "./export-formats";
import {
    minBackupPasswordLength,
    passwordScore,
    strengthLabels,
} from "./password-strength";
import { InfoHint } from "./primitives";

/**
 * The pieces the export, backup and restore panels share.
 *
 * One module so the four surfaces cannot drift: a format row looks the same
 * in the export picker and in the restore summary, a password field carries the
 * same reveal button everywhere, and every action reports its result through
 * the same `ActionStatus` line. Nothing here knows about the export core; it
 * only renders the state the page hands it.
 */

// ---------------------------------------------------------------- feedback

export type ActionStatus =
    | { state: "idle" }
    | { state: "working" }
    | { state: "success"; message: string }
    | { state: "failed"; message: string }
    | { state: "disabled"; message: string };

/**
 * One line under an action: progress, the result, or the reason it cannot run.
 * A failure is `role="alert"` so it is announced, and it is never styled as a
 * success: a screen that reports a WebDAV upload as done when the browser
 * blocked it is worse than one that says nothing.
 */
export const ActionStatusLine: React.FC<{ status: ActionStatus }> = ({
    status,
}) => {
    if (status.state == "idle") return null;
    const palette =
        status.state == "failed"
            ? "critical.main"
            : status.state == "success"
              ? "accent.main"
              : "text.muted";
    return (
        <Stack
            direction="row"
            role={status.state == "failed" ? "alert" : "status"}
            aria-live={status.state == "failed" ? "assertive" : "polite"}
            sx={{ gap: 0.75, alignItems: "flex-start", minWidth: 0 }}
        >
            <Box
                aria-hidden
                sx={{
                    display: "flex",
                    mt: "1px",
                    color: palette,
                    flexShrink: 0,
                }}
            >
                {status.state == "working" ? (
                    <CircularProgress size={12} color="inherit" />
                ) : status.state == "success" ? (
                    <HugeiconsIcon
                        icon={Tick02Icon}
                        size={14}
                        strokeWidth={2.2}
                    />
                ) : status.state == "failed" ? (
                    <HugeiconsIcon
                        icon={Alert02Icon}
                        size={14}
                        strokeWidth={2}
                    />
                ) : (
                    <HugeiconsIcon
                        icon={InformationCircleIcon}
                        size={14}
                        strokeWidth={1.8}
                    />
                )}
            </Box>
            <Typography
                component="p"
                sx={{
                    m: 0,
                    fontSize: 12,
                    fontWeight: 500,
                    lineHeight: "18px",
                    color: palette,
                    textWrap: "pretty",
                    overflowWrap: "anywhere",
                }}
            >
                {"message" in status ? status.message : null}
            </Typography>
        </Stack>
    );
};

interface ActionButtonProps {
    label: string;
    workingLabel: string;
    status: ActionStatus;
    onClick: () => void;
    /** Extra reason the action cannot run, shown even when `status` is idle. */
    blockedReason?: string;
    primary?: boolean;
    disabled?: boolean;
}

/**
 * The action itself. The label changes to the working label while the promise
 * is in flight, the button stays reachable but not clickable, and a spinner
 * replaces the text so a slow Argon2id derivation does not look like a dead
 * button.
 */
export const ActionButton: React.FC<ActionButtonProps> = ({
    label,
    workingLabel,
    status,
    onClick,
    blockedReason,
    primary,
    disabled,
}) => {
    const working = status.state == "working";
    const isDisabled = disabled || working || !!blockedReason;
    return (
        <FocusVisibleButton
            color="secondary"
            onClick={onClick}
            disabled={isDisabled}
            aria-disabled={isDisabled}
            aria-busy={working}
            sx={primary ? primaryButtonSx : secondaryButtonSx}
        >
            <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                {working && <CircularProgress size={13} color="inherit" />}
                <Box component="span">{working ? workingLabel : label}</Box>
            </Stack>
        </FocusVisibleButton>
    );
};

// ---------------------------------------------------------------- headings

export const GroupLabel: React.FC<{ title: string; hint?: string }> = ({
    title,
    hint,
}) => (
    <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
        <Typography sx={{ fontSize: 13, fontWeight: 700, lineHeight: "20px" }}>
            {title}
        </Typography>
        {hint && <InfoHint text={hint} />}
    </Stack>
);

// ---------------------------------------------------------------- format

interface FormatRadioGroupProps {
    options: readonly FormatOption[];
    value: ExportFormatID;
    onChange: (id: ExportFormatID) => void;
    /** Localized reason for a format whose capability flag is off. */
    gatedReason: (option: FormatOption) => string | undefined;
}

/**
 * Format picker. A disabled option stays visible with the reason attached
 * under it: the Ente official export exists, is planned, and is waiting for
 * verification, which is information worth more than an absent row. `fieldset`
 * and native radios keep it one tab stop per option and announced as a group.
 *
 * The group is named by `aria-label` rather than a `<legend>`: a legend is laid
 * out inside the fieldset's grid area, so hiding one still left a 390px-wide box
 * that widened the page on a phone.
 */
export const FormatRadioGroup: React.FC<FormatRadioGroupProps> = ({
    options,
    value,
    onChange,
    gatedReason,
}) => (
    <Box
        component="fieldset"
        aria-label={t("aw_export_format_title")}
        sx={{ m: 0, p: 0, border: 0, minWidth: 0, display: "grid", gap: 0.75 }}
    >
        {options.map((option) => {
            const reason = gatedReason(option);
            const checked = option.id == value;
            return (
                <FormatRow
                    key={option.id}
                    name="export-format"
                    value={option.id}
                    checked={checked}
                    disabled={!!reason}
                    disabledReason={reason}
                    onSelect={() => onChange(option.id)}
                    label={t(formatLabelKey(option.id))}
                    description={t(`${formatLabelKey(option.id)}_body`)}
                    tag={
                        option.experimental
                            ? t("aw_export_format_experimental")
                            : option.plaintext
                              ? t("aw_export_format_plaintext_tag")
                              : t("aw_export_format_encrypted_tag")
                    }
                    plaintext={option.plaintext}
                />
            );
        })}
    </Box>
);

interface FormatRowProps {
    name: string;
    value: string;
    checked: boolean;
    disabled?: boolean;
    disabledReason?: string;
    onSelect: () => void;
    label: string;
    description?: string;
    tag?: string;
    plaintext?: boolean;
}

/**
 * One radio row. The whole row is the label, so the target is the full width
 * on a phone; the native input keeps keyboard and screen-reader semantics.
 */
export const FormatRow: React.FC<FormatRowProps> = ({
    name,
    value,
    checked,
    disabled,
    disabledReason,
    onSelect,
    label,
    description,
    tag,
    plaintext,
}) => (
    <Box
        component="label"
        sx={(theme) => ({
            display: "flex",
            alignItems: "flex-start",
            gap: 1.25,
            px: 1.25,
            py: 1,
            borderRadius: "10px",
            border: "1px solid",
            borderColor: checked ? "accent.main" : "stroke.faint",
            backgroundColor: checked
                ? "rgba(150, 16, 214, 0.05)"
                : "transparent",
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.75 : 1,
            ...theme.applyStyles("dark", {
                backgroundColor: checked
                    ? "rgba(199, 108, 255, 0.10)"
                    : "transparent",
            }),
        })}
    >
        <Box
            component="input"
            type="radio"
            name={name}
            value={value}
            checked={checked}
            disabled={disabled}
            onChange={onSelect}
            sx={{ m: 0, mt: "2px", flexShrink: 0 }}
        />
        <Stack sx={{ flex: 1, minWidth: 0, gap: 0.25 }}>
            <Stack
                direction="row"
                sx={{ gap: 0.75, alignItems: "center", flexWrap: "wrap" }}
            >
                <Typography sx={{ fontSize: 13.5, fontWeight: 650 }}>
                    {label}
                </Typography>
                {tag && (
                    <Box
                        component="span"
                        sx={plaintext ? plaintextTagSx : tagSx}
                    >
                        {tag}
                    </Box>
                )}
            </Stack>
            {description && (
                <Typography
                    sx={{
                        fontSize: 12,
                        fontWeight: 500,
                        lineHeight: "17px",
                        color: "text.muted",
                        textWrap: "pretty",
                    }}
                >
                    {description}
                </Typography>
            )}
            {disabledReason && (
                <Stack
                    direction="row"
                    sx={{ gap: 0.5, alignItems: "flex-start" }}
                >
                    <Box
                        aria-hidden
                        sx={{ display: "flex", mt: "1px", color: "text.faint" }}
                    >
                        <HugeiconsIcon
                            icon={InformationCircleIcon}
                            size={13}
                            strokeWidth={1.8}
                        />
                    </Box>
                    <Typography
                        sx={{
                            fontSize: 11.5,
                            fontWeight: 500,
                            lineHeight: "16px",
                            color: "text.faint",
                            textWrap: "pretty",
                        }}
                    >
                        {disabledReason}
                    </Typography>
                </Stack>
            )}
        </Stack>
    </Box>
);

// ---------------------------------------------------------------- checkbox

interface CheckRowProps {
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
    disabled?: boolean;
    /** Renders the label in the warning colour: an acknowledgement. */
    warn?: boolean;
}

export const CheckRow: React.FC<CheckRowProps> = ({
    checked,
    onChange,
    label,
    disabled,
    warn,
}) => (
    <Box
        component="label"
        sx={{
            display: "flex",
            alignItems: "flex-start",
            gap: 1,
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.7 : 1,
        }}
    >
        <Box
            component="input"
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
            sx={{ m: 0, mt: "2px", flexShrink: 0 }}
        />
        <Typography
            sx={{
                fontSize: 12.5,
                fontWeight: 550,
                lineHeight: "18px",
                color: warn ? "critical.main" : "text.base",
                textWrap: "pretty",
            }}
        >
            {label}
        </Typography>
    </Box>
);

// ---------------------------------------------------------------- password

interface PasswordFieldProps {
    value: string;
    onChange: (next: string) => void;
    label: string;
    id?: string;
    autoComplete?: string;
    helperText?: string;
    error?: boolean;
    endAdornment?: React.ReactNode;
}

/** One password input, with a reveal control and no spelling correction. */
export const PasswordField: React.FC<PasswordFieldProps> = ({
    value,
    onChange,
    label,
    id,
    autoComplete = "new-password",
    helperText,
    error,
    endAdornment,
}) => {
    const [revealed, setRevealed] = useState(false);
    return (
        <TextField
            id={id}
            type={revealed ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            label={label}
            size="small"
            fullWidth
            error={error}
            helperText={helperText}
            slotProps={{
                inputLabel: { shrink: true },
                htmlInput: {
                    autoComplete,
                    spellCheck: false,
                    autoCapitalize: "off",
                    ...(id ? { "data-testid": id } : {}),
                },
                input: {
                    endAdornment: (
                        <Stack
                            direction="row"
                            sx={{ gap: 0.25, alignItems: "center" }}
                        >
                            {endAdornment}
                            <FocusVisibleButton
                                color="secondary"
                                onClick={() => setRevealed((v) => !v)}
                                aria-label={
                                    revealed
                                        ? t("aw_backup_password_hide")
                                        : t("aw_backup_password_show")
                                }
                                title={
                                    revealed
                                        ? t("aw_backup_password_hide")
                                        : t("aw_backup_password_show")
                                }
                                sx={revealButtonSx}
                            >
                                <HugeiconsIcon
                                    icon={revealed ? ViewOffIcon : ViewIcon}
                                    size={16}
                                    strokeWidth={1.8}
                                />
                            </FocusVisibleButton>
                        </Stack>
                    ),
                },
            }}
            sx={fieldSx}
        />
    );
};

interface BackupPasswordPanelProps {
    password: string;
    repeat: string;
    onPassword: (next: string) => void;
    onRepeat: (next: string) => void;
}

/**
 * Backup password with its confirmation and strength hint.
 *
 * The two fields are checked against each other and against a minimum length
 * before the button unlocks, but the actual key derivation is the core's: this
 * panel never derives, hashes or stores anything.
 */
export const BackupPasswordPanel: React.FC<BackupPasswordPanelProps> = ({
    password,
    repeat,
    onPassword,
    onRepeat,
}) => {
    const tooShort =
        password.length > 0 && password.length < minBackupPasswordLength;
    const mismatch = repeat.length > 0 && repeat !== password;
    const score = useMemo(() => passwordScore(password), [password]);
    return (
        <Stack sx={{ gap: 1.25 }}>
            <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                    {t("aw_backup_password_title")}
                </Typography>
                <InfoHint text={t("aw_backup_password_hint")} />
            </Stack>
            <Stack direction={{ xs: "column", sm: "row" }} sx={{ gap: 1.25 }}>
                <PasswordField
                    id="backup-password"
                    value={password}
                    onChange={onPassword}
                    label={t("aw_backup_password_label")}
                    helperText={
                        tooShort
                            ? t("aw_backup_password_too_short", {
                                  count: minBackupPasswordLength,
                              })
                            : undefined
                    }
                    error={tooShort}
                />
                <PasswordField
                    id="backup-password-repeat"
                    value={repeat}
                    onChange={onRepeat}
                    label={t("aw_backup_password_repeat_label")}
                    helperText={
                        mismatch
                            ? t("aw_backup_password_mismatch")
                            : repeat
                              ? t("aw_backup_password_match")
                              : undefined
                    }
                    error={mismatch}
                />
            </Stack>
            <Stack sx={{ gap: 0.5 }}>
                <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                    <LinearProgress
                        variant="determinate"
                        value={((score + 1) / 4) * 100}
                        aria-hidden
                        sx={strengthBarSx(score)}
                    />
                    <Typography
                        sx={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            minWidth: 32,
                            textAlign: "right",
                            color: "text.muted",
                        }}
                    >
                        {password ? t(strengthLabels[score]) : ""}
                    </Typography>
                </Stack>
                <Typography
                    sx={{
                        fontSize: 11.5,
                        fontWeight: 500,
                        lineHeight: "16px",
                        color: "text.faint",
                        textWrap: "pretty",
                    }}
                >
                    {t("aw_backup_strength_hint")}
                </Typography>
            </Stack>
        </Stack>
    );
};

// ---------------------------------------------------------------- entries

export interface EntryRowModel {
    id: string;
    issuer: string;
    account: string;
    type: string;
    sourceId: string;
    sourceLabel: string;
    trashed: boolean;
    notSynced: boolean;
}

interface EntrySelectionListProps {
    entries: readonly EntryRowModel[];
    selected: ReadonlySet<string>;
    onToggle: (id: string) => void;
    onAll: () => void;
    onNone: () => void;
    /** How many rows to render before summarising the rest. */
    limit?: number;
}

/**
 * The entry list used by the "chosen codes" scope. Secrets are deliberately
 * absent: a picker only needs to know which row is which, and rendering a
 * secret in a scrollable list is how it ends up in a screenshot.
 */
export const EntrySelectionList: React.FC<EntrySelectionListProps> = ({
    entries,
    selected,
    onToggle,
    onAll,
    onNone,
    limit = 12,
}) => {
    const shown = entries.slice(0, limit);
    const hidden = entries.length - shown.length;
    return (
        <Stack sx={{ gap: 1 }}>
            <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                <FocusVisibleButton
                    color="secondary"
                    onClick={onAll}
                    sx={smallButtonSx}
                >
                    {t("aw_export_select_all")}
                </FocusVisibleButton>
                <FocusVisibleButton
                    color="secondary"
                    onClick={onNone}
                    sx={smallButtonSx}
                >
                    {t("aw_export_select_none")}
                </FocusVisibleButton>
            </Stack>
            <Box
                component="ul"
                sx={{
                    listStyle: "none",
                    m: 0,
                    p: 0,
                    display: "grid",
                    gap: 0.5,
                    maxHeight: 320,
                    overflowY: "auto",
                }}
            >
                {shown.map((entry) => (
                    <Box component="li" key={entry.id}>
                        <Box
                            component="label"
                            sx={{
                                display: "flex",
                                gap: 1,
                                alignItems: "flex-start",
                                px: 1,
                                py: 0.75,
                                borderRadius: "8px",
                                cursor: "pointer",
                                "&:hover": { backgroundColor: "fill.faint" },
                            }}
                        >
                            <Box
                                component="input"
                                type="checkbox"
                                checked={selected.has(entry.id)}
                                onChange={() => onToggle(entry.id)}
                                aria-label={`${entry.issuer} ${entry.account}`}
                                sx={{ m: 0, mt: "2px", flexShrink: 0 }}
                            />
                            <Stack sx={{ minWidth: 0, gap: 0.25 }}>
                                <Typography
                                    noWrap
                                    sx={{ fontSize: 13, fontWeight: 600 }}
                                >
                                    {entry.issuer || "—"}
                                    {entry.account ? ` · ${entry.account}` : ""}
                                </Typography>
                                <Stack
                                    direction="row"
                                    sx={{
                                        gap: 0.5,
                                        alignItems: "center",
                                        flexWrap: "wrap",
                                    }}
                                >
                                    <Typography
                                        component="span"
                                        sx={{
                                            fontSize: 11,
                                            color: "text.faint",
                                        }}
                                    >
                                        {entry.sourceLabel} ·{" "}
                                        {entry.type.toUpperCase()}
                                    </Typography>
                                    {entry.trashed && (
                                        <Box
                                            component="span"
                                            sx={plaintextTagSx}
                                        >
                                            {t("aw_export_entry_trashed")}
                                        </Box>
                                    )}
                                    {entry.notSynced && (
                                        <Box component="span" sx={tagSx}>
                                            {t("aw_export_entry_not_synced")}
                                        </Box>
                                    )}
                                </Stack>
                            </Stack>
                        </Box>
                    </Box>
                ))}
            </Box>
            {hidden > 0 && (
                <Typography sx={{ fontSize: 11.5, color: "text.faint" }}>
                    {t("aw_export_entries_more", { count: hidden })}
                </Typography>
            )}
        </Stack>
    );
};

// ---------------------------------------------------------------- styles

const visuallyHidden = {
    position: "absolute",
    width: 1,
    height: 1,
    p: 0,
    m: -1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    border: 0,
};

const tagSx = {
    display: "inline-flex",
    alignItems: "center",
    height: 18,
    px: 0.6,
    borderRadius: "5px",
    fontSize: 10.5,
    fontWeight: 700,
    color: "text.muted",
    backgroundColor: "fill.faint",
};

const plaintextTagSx = {
    ...tagSx,
    color: "#b54708",
    backgroundColor: "rgba(247, 144, 9, 0.14)",
};

const fieldSx = {
    "& .MuiFormHelperText-root": {
        mx: 0,
        mt: 0.5,
        fontSize: 11.5,
        fontWeight: 500,
        lineHeight: "16px",
    },
};

const revealButtonSx = (theme: Theme) => ({
    minWidth: 0,
    width: 26,
    height: 26,
    p: 0,
    borderRadius: "6px",
    color: "text.muted",
    "&:hover": { backgroundColor: islandControlLight },
    ...theme.applyStyles("dark", { "&:hover": { backgroundColor: "#2f2f2f" } }),
});

const strengthBarSx = (score: number) => (theme: Theme) => ({
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: islandControlLight,
    "& .MuiLinearProgress-bar": {
        borderRadius: 3,
        backgroundColor: ["#dc2626", "#f79009", "#9610d6", "#039855"][score],
    },
    ...theme.applyStyles("dark", { backgroundColor: islandControlDark }),
});

export const secondaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 1.75,
    flexShrink: 0,
    borderRadius: "9px",
    fontSize: 12.5,
    fontWeight: 700,
    color: "text.base",
    textTransform: "none",
    backgroundColor: islandSurfaceLight,
    border: "1px solid",
    borderColor: "stroke.faint",
    "&:hover": { backgroundColor: islandControlLight },
    "&.Mui-disabled": { color: "text.faint" },
    ...theme.applyStyles("dark", {
        backgroundColor: "#212121",
        "&:hover": { backgroundColor: "#2b2b2b" },
    }),
});

export const primaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 2,
    flexShrink: 0,
    borderRadius: "9px",
    fontSize: 12.5,
    fontWeight: 700,
    color: "#fff",
    textTransform: "none",
    backgroundColor: theme.vars.palette.accent.main,
    "&:hover": { filter: "brightness(1.08)" },
    "&.Mui-disabled": { color: "text.faint", backgroundColor: "fill.faint" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
});

const smallButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 28,
    px: 1.25,
    borderRadius: "7px",
    fontSize: 11.5,
    fontWeight: 700,
    color: "text.muted",
    textTransform: "none",
    backgroundColor: islandControlLight,
    "&:hover": { backgroundColor: "#ececec" },
    ...theme.applyStyles("dark", {
        backgroundColor: "#262626",
        "&:hover": { backgroundColor: "#2f2f2f" },
    }),
});

export { fieldSx, plaintextTagSx, smallButtonSx, tagSx, visuallyHidden };
