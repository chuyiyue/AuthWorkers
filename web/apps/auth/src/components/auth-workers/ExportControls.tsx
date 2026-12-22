import {
    Alert02Icon,
    ArchiveArrowDownIcon,
    CheckmarkCircle02Icon,
    CircleIcon,
    CsvIcon,
    FileBracesIcon,
    InformationCircleIcon,
    Link01Icon,
    Search01Icon,
    SquareLock02Icon,
    TextIcon,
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
import { t } from "i18next";
import React, { useMemo, useState } from "react";
import { islandControlDark, islandControlLight } from "../AuthLayout";
import { DataSourceIcon, type DataSourceID } from "./DataSourceIdentity";
import {
    minBackupPasswordLength,
    passwordScore,
    strengthLabels,
} from "./password-strength";
import { AppButton, DisabledNote } from "./ui";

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
    status: ActionStatus;
    onClick: () => void;
    blockedReason?: string;
    primary?: boolean;
    disabled?: boolean;
}

export const ActionButton: React.FC<ActionButtonProps> = ({
    label,
    status,
    onClick,
    blockedReason,
    primary,
    disabled,
}) => (
    <Stack sx={{ alignItems: "flex-start", gap: 0.5 }}>
        <AppButton
            label={label}
            tone={primary ? "primary" : "secondary"}
            onClick={onClick}
            busy={status.state === "working"}
            disabled={disabled || !!blockedReason}
        />
        {blockedReason && <DisabledNote reason={blockedReason} />}
    </Stack>
);

// ---------------------------------------------------------------- format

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

// ---------------------------------------------------------------- format cards

/** The glyph a format card is drawn with, keyed by `formatIcons`. */
const formatGlyph = {
    text: TextIcon,
    json: FileBracesIcon,
    link: Link01Icon,
    csv: CsvIcon,
    lock: SquareLock02Icon,
    archive: ArchiveArrowDownIcon,
} as const;

export type FormatGlyph = keyof typeof formatGlyph;

/**
 * One format, as a card: a glyph, the name, and the badge that says whether it
 * writes secrets or a sealed file. Selection is the card's own state — the
 * accent border, the tinted surface and a tick in the corner — so the picker
 * reads as a row of choices instead of a list of radio buttons. The whole card
 * is the label of a native radio, which keeps keyboard and screen-reader
 * semantics even though the input itself is not drawn.
 */
export const FormatCard: React.FC<{
    name: string;
    value: string;
    checked: boolean;
    glyph: FormatGlyph;
    label: string;
    tag: string;
    plaintext: boolean;
    disabled?: boolean;
    disabledReason?: string;
    onSelect: () => void;
}> = ({
    name,
    value,
    checked,
    glyph,
    label,
    tag,
    plaintext,
    disabled,
    disabledReason,
    onSelect,
}) => (
    <Box
        component="label"
        sx={(theme) => ({
            position: "relative",
            display: "flex",
            flexDirection: "column",
            gap: 0.75,
            minHeight: 84,
            px: 1.5,
            py: 1.25,
            borderRadius: "12px",
            border: "1px solid",
            borderColor: checked ? "accent.main" : "stroke.faint",
            backgroundColor: checked
                ? "rgba(150, 16, 214, 0.05)"
                : "background.paper",
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.6 : 1,
            transition: "border-color 120ms, background-color 120ms",
            "&:hover": { borderColor: disabled ? undefined : "accent.main" },
            ...theme.applyStyles("dark", {
                backgroundColor: checked
                    ? "rgba(199, 108, 255, 0.10)"
                    : "background.paper",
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
            sx={visuallyHidden}
        />
        <Stack direction="row" sx={{ alignItems: "center", gap: 1 }}>
            <Box
                aria-hidden
                sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 30,
                    height: 30,
                    borderRadius: "9px",
                    flexShrink: 0,
                    color: checked ? "accent.main" : "text.muted",
                    backgroundColor: "fill.faint",
                }}
            >
                <HugeiconsIcon
                    icon={formatGlyph[glyph]}
                    size={17}
                    strokeWidth={1.8}
                />
            </Box>
            {checked && !disabled && (
                <Box
                    aria-hidden
                    sx={{
                        ml: "auto",
                        display: "flex",
                        color: "accent.main",
                    }}
                >
                    <HugeiconsIcon
                        icon={CheckmarkCircle02Icon}
                        size={16}
                        strokeWidth={2}
                    />
                </Box>
            )}
        </Stack>
        <Stack sx={{ gap: 0.4, minWidth: 0 }}>
            <Typography
                noWrap
                sx={{ fontSize: 13.5, fontWeight: 650, lineHeight: "18px" }}
            >
                {label}
            </Typography>
            <Box
                component="span"
                sx={{
                    ...(plaintext ? plaintextTagSx : tagSx),
                    alignSelf: "flex-start",
                }}
            >
                {tag}
            </Box>
            {disabledReason && <DisabledNote reason={disabledReason} />}
        </Stack>
    </Box>
);

/**
 * The grid the format cards sit in: two columns on a phone, three on a desk, so
 * six formats are two rows rather than a column that pushes the button below the
 * fold.
 */
export const FormatGrid: React.FC<React.PropsWithChildren> = ({ children }) => (
    <Box
        sx={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 0.75,
            "@media (min-width: 600px)": {
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            },
        }}
    >
        {children}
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
                            <AppButton
                                size="row"
                                iconOnly
                                label={t(
                                    revealed
                                        ? "aw_backup_password_hide"
                                        : "aw_backup_password_show",
                                )}
                                startIcon={revealed ? ViewOffIcon : ViewIcon}
                                onClick={() => setRevealed((value) => !value)}
                            />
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
            {password && (
                <Box component="details">
                    <Box
                        component="summary"
                        sx={{ cursor: "pointer", fontSize: 12 }}
                    >
                        {t("aw_backup_password_strength")}
                    </Box>
                    <Stack
                        direction="row"
                        sx={{ gap: 0.5, alignItems: "center" }}
                    >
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
                </Box>
            )}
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
    /** The source's kind, so the row draws the mark the source page draws. */
    sourceKind: DataSourceID;
    sourceLabel: string;
    trashed: boolean;
    notSynced: boolean;
}

interface EntrySelectionListProps {
    entries: readonly EntryRowModel[];
    selected: ReadonlySet<string>;
    onToggle: (id: string) => void;
    /** Selects the rows the current search leaves on screen. */
    onAll: (ids: readonly string[]) => void;
    onNone: () => void;
    /** Internal scroll: a long vault must not stretch the page. */
    maxHeight?: number;
}

/** One entry row, the same height for every row so the list lines up. */
const entryRowHeight = 44;

/** Does this row match what was typed into the search box? */
const entryMatches = (entry: EntryRowModel, query: string) => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return true;
    return [entry.issuer, entry.account, entry.sourceLabel].some((field) =>
        field.toLocaleLowerCase().includes(needle),
    );
};

/**
 * The entry list used by the "chosen codes" scope: a search box, a select-all
 * for what the search leaves, the count of what is ticked, and one compact row
 * per entry.
 *
 * Secrets are deliberately absent. A picker only needs to know which row is
 * which, and rendering a secret in a scrollable list is how it ends up in a
 * screenshot. The row is the label of a native checkbox, so the whole line
 * toggles and the keyboard works; the tick sits on the right, after the text.
 */
export const EntrySelectionList: React.FC<EntrySelectionListProps> = ({
    entries,
    selected,
    onToggle,
    onAll,
    onNone,
    maxHeight = 300,
}) => {
    const [query, setQuery] = useState("");
    const visible = entries.filter((entry) => entryMatches(entry, query));
    const selectedVisible = visible.filter((entry) => selected.has(entry.id));
    const allVisibleSelected =
        visible.length > 0 && selectedVisible.length == visible.length;
    const noneSelected = selected.size == 0;

    return (
        <Stack sx={{ gap: 1 }}>
            <TextField
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("aw_export_entries_search")}
                size="small"
                fullWidth
                slotProps={{
                    htmlInput: {
                        "aria-label": t("aw_export_entries_search"),
                        autoComplete: "off",
                        spellCheck: false,
                    },
                    input: {
                        startAdornment: (
                            <Box
                                aria-hidden
                                sx={{
                                    display: "flex",
                                    mr: 0.75,
                                    color: "text.faint",
                                }}
                            >
                                <HugeiconsIcon
                                    icon={Search01Icon}
                                    size={15}
                                    strokeWidth={1.9}
                                />
                            </Box>
                        ),
                    },
                }}
                sx={searchFieldSx}
            />
            <Stack
                direction="row"
                sx={{
                    gap: 1,
                    alignItems: "center",
                    flexWrap: "wrap",
                }}
            >
                <AppButton
                    size="row"
                    onClick={() =>
                        onAll(visible.map((entry) => entry.id))
                    }
                    disabled={visible.length == 0 || allVisibleSelected}
                    label={t("aw_export_select_all")}
                />
                <AppButton
                    size="row"
                    onClick={onNone}
                    disabled={noneSelected}
                    label={t("aw_export_select_none")}
                />
                <Typography
                    sx={{
                        ml: "auto",
                        fontSize: 12,
                        fontWeight: 700,
                        color: noneSelected ? "text.faint" : "text.muted",
                        fontVariantNumeric: "tabular-nums",
                    }}
                >
                    {t("aw_export_selected_count", { count: selected.size })}
                </Typography>
            </Stack>
            {visible.length == 0 ? (
                <Typography
                    sx={{
                        py: 1.5,
                        fontSize: 12,
                        fontWeight: 500,
                        color: "text.faint",
                    }}
                >
                    {t("aw_export_entries_no_match")}
                </Typography>
            ) : (
                <Box
                    component="ul"
                    sx={{
                        listStyle: "none",
                        m: 0,
                        p: 0,
                        maxHeight,
                        overflowY: "auto",
                        border: "1px solid",
                        borderColor: "stroke.faint",
                        borderRadius: "10px",
                    }}
                >
                    {visible.map((entry, index) => {
                        const checked = selected.has(entry.id);
                        return (
                            <Box
                                component="li"
                                key={entry.id}
                                sx={{ borderTop: index ? "1px solid" : "none", borderColor: "stroke.faint" }}
                            >
                                <Box
                                    component="label"
                                    sx={{
                                        position: "relative",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 1.25,
                                        height: entryRowHeight,
                                        px: 1.25,
                                        cursor: "pointer",
                                        "&:hover": { backgroundColor: "fill.faint" },
                                    }}
                                >
                                    <Box
                                        component="input"
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => onToggle(entry.id)}
                                        aria-label={`${entry.issuer} ${entry.account}`}
                                        sx={visuallyHidden}
                                    />
                                    <DataSourceIcon
                                        source={entry.sourceKind}
                                        size="inline"
                                    />
                                    <Stack sx={{ flex: 1, minWidth: 0, gap: "1px" }}>
                                        <Typography
                                            noWrap
                                            sx={{
                                                fontSize: 13,
                                                fontWeight: 650,
                                                lineHeight: "18px",
                                            }}
                                        >
                                            {entry.issuer || "—"}
                                            {entry.account ? ` · ${entry.account}` : ""}
                                        </Typography>
                                        <Typography
                                            noWrap
                                            sx={{
                                                fontSize: 11.5,
                                                fontWeight: 500,
                                                lineHeight: "16px",
                                                color: "text.muted",
                                            }}
                                        >
                                            {entry.sourceLabel}
                                            {entry.trashed
                                                ? ` · ${t("aw_export_entry_trashed")}`
                                                : ""}
                                            {entry.notSynced
                                                ? ` · ${t("aw_export_entry_not_synced")}`
                                                : ""}
                                        </Typography>
                                    </Stack>
                                    <Box
                                        aria-hidden
                                        sx={{
                                            display: "flex",
                                            flexShrink: 0,
                                            color: checked
                                                ? "accent.main"
                                                : "text.faint",
                                        }}
                                    >
                                        <HugeiconsIcon
                                            icon={checked ? CheckmarkCircle02Icon : CircleIcon}
                                            size={18}
                                            strokeWidth={1.9}
                                        />
                                    </Box>
                                </Box>
                            </Box>
                        );
                    })}
                </Box>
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

/** The entry list's search box: one row tall, no label of its own. */
const searchFieldSx = {
    "& .MuiOutlinedInput-root": {
        minHeight: 38,
        fontSize: 12.5,
        backgroundColor: "fill.faint",
        "& fieldset": { borderColor: "transparent" },
        "&:hover fieldset": { borderColor: "stroke.faint" },
        "&.Mui-focused fieldset": { borderColor: "accent.main" },
    },
};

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

/**
 * The two sizes this module's buttons take, both read from the shared button so
 * an action here matches an action on any other screen.
 */

export { fieldSx, plaintextTagSx, tagSx, visuallyHidden };
