import {
    entryInputFrom,
    normalizeSecret,
    parseOtpAuthURI,
    type VaultParseFailure,
} from "@/services/auth-workers/vault/otpauth";
import {
    getUiSettings,
    type VaultEntry,
    type VaultEntryFields,
    type VaultEntryInput,
    type VaultEntryType,
    type VaultOTPAlgorithm,
} from "@/services/auth-workers/vault/ui-session";
import { getProviders } from "@/services/auth-workers/vault/vault-session";
import {
    ArrowDown01Icon,
    InformationCircleIcon,
    Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    Checkbox,
    Divider,
    MenuItem,
    Stack,
    TextField,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { t } from "i18next";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    islandControlDark,
    islandControlLight,
    islandSurfaceLight,
} from "../AuthLayout";
import { DataSourceIcon } from "./DataSourceIdentity";
import { sourceIconSrc } from "./source-icons";
import { InfoHint } from "./primitives";

/**
 * One form for adding and for editing. The brief asks for exactly that: the
 * edit screen is the add screen with values already in it, so the two can never
 * drift into accepting different shapes.
 *
 * Layout follows the app's own settings screens rather than a dialog: a mobile
 * keyboard over a modal is its own problem, and a page can be linked to.
 *
 * Required fields are three (issuer, account, secret). Everything that has a
 * correct default — type, digits, period, algorithm, tags, note, pin — sits
 * behind "advanced", collapsed, because an authenticator user rarely needs it
 * and an expert knows to look.
 */

export type VaultFormSubmission =
    | { status: "idle" }
    | { status: "submitting" }
    | { status: "success" }
    | { status: "failed"; message: string };

export interface VaultFormDuplicate {
    /** The entry that already has this issuer + account. */
    entry: VaultEntry;
}

interface VaultEntryFormProps {
    mode: "add" | "edit";
    /** Present when editing; its values seed the fields. */
    entry?: VaultEntry;
    /** Existing entries, for the duplicate question when adding. */
    entries: VaultEntry[];
    submission: VaultFormSubmission;
    /** The ticked sources; the entry's own source is never one of them. */
    onSubmit: (input: VaultEntryInput, syncTargetSourceIds: string[]) => void;
    onCancel: () => void;
}

export const VaultEntryForm: React.FC<VaultEntryFormProps> = ({
    mode,
    entry,
    entries,
    submission,
    onSubmit,
    onCancel,
}) => {
    const [fields, setFields] = useState<VaultEntryFields>(() =>
        seedFields(entry),
    );
    const [targets, setTargets] = useState<string[]>(() =>
        entry
            ? (entry.syncTargetSourceIds ??
              (entry.syncTargetSourceId ? [entry.syncTargetSourceId] : []))
            : [],
    );
    const [secret, setSecret] = useState(entry?.secret ?? "");
    const [secretVisible, setSecretVisible] = useState(false);
    const [secretTouched, setSecretTouched] = useState(false);
    const [issuerTouched, setIssuerTouched] = useState(false);
    const [accountTouched, setAccountTouched] = useState(false);
    const [uriText, setUriText] = useState("");
    const [uriFailure, setUriFailure] = useState<VaultParseFailure>();
    const [uriAccepted, setUriAccepted] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(
        mode == "edit" && !isAllDefault(entry),
    );
    const [tagDraft, setTagDraft] = useState("");
    const [duplicate, setDuplicate] = useState<VaultFormDuplicate>();
    const [duplicateOverride, setDuplicateOverride] = useState(false);

    const secretCheck = useMemo(() => normalizeSecret(secret), [secret]);
    const secretError =
        secretTouched && !secretCheck.valid ? t("aw_vault_secret_invalid") : "";
    const issuerError = !fields.issuer.trim()
        ? t("aw_vault_field_required")
        : "";
    const accountError = !fields.account.trim()
        ? t("aw_vault_field_required")
        : "";

    const isSubmitting = submission.status == "submitting";
    const canSubmit =
        !!fields.issuer.trim() &&
        !!fields.account.trim() &&
        secretCheck.valid &&
        !isSubmitting;

    const patch = useCallback(
        (next: Partial<VaultEntryFields>) =>
            setFields((current) => ({ ...current, ...next })),
        [],
    );

    const applyURI = useCallback(() => {
        const result = parseOtpAuthURI(uriText);
        if (!result.ok) {
            setUriAccepted(false);
            setUriFailure(result.failure);
            return;
        }
        setUriFailure(undefined);
        setUriAccepted(true);
        setFields(result.fields);
        setSecret(result.secret);
        setUriText("");
    }, [uriText]);

    const submit = useCallback(() => {
        setSecretTouched(true);
        setIssuerTouched(true);
        setAccountTouched(true);
        if (!canSubmit) return;

        if (mode == "add" && !duplicateOverride) {
            const collision = entries.find(
                (existing) =>
                    existing.type == fields.type &&
                    existing.issuer.trim().toLowerCase() ==
                        fields.issuer.trim().toLowerCase() &&
                    existing.account.trim().toLowerCase() ==
                        fields.account.trim().toLowerCase(),
            );
            if (collision) {
                setDuplicate({ entry: collision });
                return;
            }
        }
        onSubmit(entryInputFrom(fields, secretCheck.secret), targets);
    }, [
        canSubmit,
        duplicateOverride,
        entries,
        fields,
        mode,
        onSubmit,
        targets,
        secretCheck.secret,
        setAccountTouched,
        setIssuerTouched,
        setSecretTouched,
    ]);

    // A failed first submit is the only time the fields shout simultaneously;
    // after that they settle into the per-field messages above.
    useEffect(() => {
        if (submission.status != "failed") return;
        setSecretTouched(true);
    }, [submission.status]);

    const addTag = () => {
        const tag = tagDraft.trim();
        if (!tag) return;
        if (!fields.tags.includes(tag)) patch({ tags: [...fields.tags, tag] });
        setTagDraft("");
    };

    return (
        <Stack
            component="form"
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
            sx={{
                borderRadius: "16px",
                border: "1px solid",
                borderColor: "stroke.faint",
                backgroundColor: "surface",
                overflow: "hidden",
            }}
        >
            <Stack sx={{ px: 2, pt: 2, pb: 1.75, gap: 2 }}>
                <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                    <DataSourceIcon source="kv" />
                    <Stack sx={{ gap: 0.25 }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 700 }}>
                            {mode == "add"
                                ? t("aw_vault_add_title")
                                : t("aw_vault_edit_title")}
                        </Typography>
                        <Typography
                            sx={{
                                fontSize: 12,
                                fontWeight: 500,
                                color: "text.muted",
                            }}
                        >
                            {mode == "add"
                                ? t("aw_vault_add_subtitle")
                                : t("aw_vault_edit_subtitle")}
                        </Typography>
                    </Stack>
                </Stack>

                {mode == "add" && (
                    <Stack sx={{ gap: 1 }}>
                        <Stack
                            direction="row"
                            sx={{ gap: 1, alignItems: "flex-end" }}
                        >
                            <TextField
                                value={uriText}
                                onChange={(e) => {
                                    setUriText(e.target.value);
                                    setUriFailure(undefined);
                                    setUriAccepted(false);
                                }}
                                id="vault-uri"
                                placeholder="otpauth://totp/Example:demo@example.com?secret=..."
                                label={t("aw_vault_uri_label")}
                                size="small"
                                fullWidth
                                error={!!uriFailure}
                                helperText={
                                    uriFailure
                                        ? t(parseFailureKey(uriFailure))
                                        : uriAccepted
                                          ? t("aw_vault_uri_filled")
                                          : undefined
                                }
                                slotProps={{
                                    inputLabel: { shrink: true },
                                    htmlInput: { spellCheck: false },
                                }}
                                sx={fieldSx}
                            />
                            <FocusVisibleButton
                                color="secondary"
                                onClick={applyURI}
                                disabled={!uriText.trim()}
                                sx={secondaryButtonSx}
                            >
                                {t("aw_vault_uri_fill")}
                            </FocusVisibleButton>
                        </Stack>
                        <Stack
                            direction="row"
                            sx={{ gap: 0.5, alignItems: "center" }}
                        >
                            <Box
                                aria-hidden
                                sx={{ display: "flex", color: "text.faint" }}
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
                                    color: "text.faint",
                                }}
                            >
                                {t("aw_vault_uri_help")}
                            </Typography>
                        </Stack>
                    </Stack>
                )}

                <Stack
                    direction={{ xs: "column", sm: "row" }}
                    sx={{ gap: 1.5 }}
                >
                    <TextField
                        value={fields.issuer}
                        onChange={(e) => patch({ issuer: e.target.value })}
                        id="vault-issuer"
                        onBlur={() => setIssuerTouched(true)}
                        label={t("aw_vault_issuer")}
                        placeholder={t("aw_vault_issuer_placeholder")}
                        size="small"
                        fullWidth
                        required
                        error={issuerTouched && !!issuerError}
                        helperText={issuerTouched ? issuerError : undefined}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={fieldSx}
                    />
                    <TextField
                        value={fields.account}
                        onChange={(e) => patch({ account: e.target.value })}
                        id="vault-account"
                        onBlur={() => setAccountTouched(true)}
                        label={t("aw_vault_account")}
                        placeholder={t("aw_vault_account_placeholder")}
                        size="small"
                        fullWidth
                        required
                        error={accountTouched && !!accountError}
                        helperText={accountTouched ? accountError : undefined}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={fieldSx}
                    />
                </Stack>

                <Stack direction="row" sx={{ gap: 1, alignItems: "flex-end" }}>
                    <TextField
                        value={secret}
                        onChange={(e) => {
                            setSecret(e.target.value);
                            setSecretTouched(true);
                        }}
                        id="vault-secret"
                        label={t("aw_vault_secret")}
                        placeholder={t("aw_vault_secret_placeholder")}
                        size="small"
                        fullWidth
                        required
                        type={secretVisible ? "text" : "password"}
                        error={secretTouched && !!secretError}
                        helperText={
                            secretTouched
                                ? secretError || t("aw_vault_secret_valid")
                                : t("aw_vault_secret_help")
                        }
                        slotProps={{
                            inputLabel: { shrink: true },
                            htmlInput: {
                                autoComplete: "off",
                                spellCheck: false,
                                autoCapitalize: "characters",
                            },
                        }}
                        sx={fieldSx}
                    />
                    <FocusVisibleButton
                        color="secondary"
                        onClick={() => setSecretVisible((visible) => !visible)}
                        sx={secondaryButtonSx}
                        aria-pressed={secretVisible}
                    >
                        {secretVisible
                            ? t("aw_vault_secret_hide")
                            : t("aw_vault_secret_show")}
                    </FocusVisibleButton>
                </Stack>

                <AdvancedToggle
                    open={advancedOpen}
                    onToggle={() => setAdvancedOpen((open) => !open)}
                />

                {advancedOpen && (
                    <Stack sx={{ gap: 1.5 }}>
                        <Stack
                            direction={{ xs: "column", sm: "row" }}
                            sx={{ gap: 1.5 }}
                        >
                            <ChoiceField
                                label={t("aw_vault_type")}
                                value={fields.type}
                                options={[
                                    { value: "totp", label: "TOTP" },
                                    { value: "hotp", label: "HOTP" },
                                ]}
                                onChange={(value) =>
                                    patch({
                                        type: value as VaultEntryType,
                                        ...(value == "hotp" &&
                                        fields.counter === undefined
                                            ? { counter: 0 }
                                            : {}),
                                    })
                                }
                            />
                            <ChoiceField
                                label={t("aw_vault_algorithm")}
                                value={fields.algorithm}
                                options={[
                                    { value: "SHA1", label: "SHA1" },
                                    { value: "SHA256", label: "SHA256" },
                                    { value: "SHA512", label: "SHA512" },
                                ]}
                                onChange={(value) =>
                                    patch({
                                        algorithm: value as VaultOTPAlgorithm,
                                    })
                                }
                            />
                        </Stack>
                        <Stack
                            direction={{ xs: "column", sm: "row" }}
                            sx={{ gap: 1.5 }}
                        >
                            <TextField
                                select
                                value={fields.digits}
                                onChange={(event) =>
                                    patch({
                                        digits: Number(event.target.value),
                                    })
                                }
                                label={t("aw_vault_digits")}
                                size="small"
                                fullWidth
                                sx={fieldSx}
                            >
                                {(fields.type === "steam" ? [5] : [6, 8]).map(
                                    (digits) => (
                                        <MenuItem key={digits} value={digits}>
                                            {digits}
                                        </MenuItem>
                                    ),
                                )}
                            </TextField>
                            {fields.type == "totp" ? (
                                <TextField
                                    value={String(fields.period)}
                                    onChange={(e) => {
                                        const period = Number(e.target.value);
                                        patch({
                                            period: Number.isInteger(period)
                                                ? Math.min(
                                                      600,
                                                      Math.max(5, period),
                                                  )
                                                : 30,
                                        });
                                    }}
                                    label={t("aw_vault_period")}
                                    type="number"
                                    size="small"
                                    fullWidth
                                    slotProps={{
                                        inputLabel: { shrink: true },
                                        htmlInput: {
                                            min: 5,
                                            max: 600,
                                            step: 1,
                                        },
                                    }}
                                    sx={fieldSx}
                                />
                            ) : (
                                <TextField
                                    value={String(fields.counter ?? 0)}
                                    onChange={(e) => {
                                        const counter = Number(e.target.value);
                                        patch({
                                            counter: Number.isInteger(counter)
                                                ? Math.max(0, counter)
                                                : 0,
                                        });
                                    }}
                                    label={t("aw_vault_counter")}
                                    type="number"
                                    size="small"
                                    fullWidth
                                    slotProps={{
                                        inputLabel: { shrink: true },
                                        htmlInput: { min: 0, step: 1 },
                                    }}
                                    sx={fieldSx}
                                />
                            )}
                        </Stack>

                        <Stack sx={{ gap: 1 }}>
                            <TextField
                                value={tagDraft}
                                onChange={(e) => setTagDraft(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key != "Enter") return;
                                    e.preventDefault();
                                    addTag();
                                }}
                                label={t("aw_vault_tags")}
                                placeholder={t("aw_vault_tags_placeholder")}
                                size="small"
                                fullWidth
                                slotProps={{ inputLabel: { shrink: true } }}
                                sx={fieldSx}
                            />
                            {fields.tags.length > 0 && (
                                <Stack
                                    direction="row"
                                    sx={{
                                        gap: 0.5,
                                        flexWrap: "wrap",
                                        rowGap: 0.5,
                                    }}
                                >
                                    {fields.tags.map((tag) => (
                                        <Box
                                            component="button"
                                            type="button"
                                            key={tag}
                                            onClick={() =>
                                                patch({
                                                    tags: fields.tags.filter(
                                                        (value) => value != tag,
                                                    ),
                                                })
                                            }
                                            aria-label={t(
                                                "aw_vault_tag_remove",
                                                { tag },
                                            )}
                                            sx={tagPillSx}
                                        >
                                            {tag}
                                            <span aria-hidden>×</span>
                                        </Box>
                                    ))}
                                </Stack>
                            )}
                        </Stack>

                        <TextField
                            value={fields.note}
                            onChange={(e) => patch({ note: e.target.value })}
                            id="vault-note"
                            label={t("aw_vault_note")}
                            size="small"
                            fullWidth
                            multiline
                            minRows={2}
                            slotProps={{ inputLabel: { shrink: true } }}
                            sx={fieldSx}
                        />

                        <Box
                            component="label"
                            sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 1,
                                fontSize: 13,
                                fontWeight: 500,
                                cursor: "pointer",
                            }}
                        >
                            <Box
                                component="input"
                                type="checkbox"
                                checked={fields.pinned}
                                onChange={(e) =>
                                    patch({ pinned: e.target.checked })
                                }
                                sx={{ m: 0, width: 16, height: 16 }}
                            />
                            {t("aw_vault_pinned")}
                        </Box>
                    </Stack>
                )}
            </Stack>

            {duplicate && (
                <DuplicateNotice
                    entry={duplicate.entry}
                    onContinue={() => {
                        setDuplicateOverride(true);
                        setDuplicate(undefined);
                        onSubmit(
                            entryInputFrom(fields, secretCheck.secret),
                            targets,
                        );
                    }}
                    onCancel={() => setDuplicate(undefined)}
                />
            )}

            {submission.status == "failed" && (
                <Box
                    role="alert"
                    sx={(theme) => ({
                        px: 2,
                        py: 1.25,
                        fontSize: 12.5,
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "critical.main",
                        backgroundColor: "rgba(220, 38, 38, 0.07)",
                        ...theme.applyStyles("dark", {
                            backgroundColor: "rgba(248, 113, 113, 0.13)",
                        }),
                    })}
                >
                    {submission.message}
                </Box>
            )}

            <SyncTargetsField
                entry={entry}
                targets={targets}
                disabled={isSubmitting}
                onChange={setTargets}
            />
            <Divider />
            <Stack
                direction="row"
                sx={{ px: 2, py: 1.5, gap: 1, alignItems: "center" }}
            >
                {submission.status == "success" && (
                    <Stack
                        role="status"
                        direction="row"
                        sx={{
                            gap: 0.5,
                            alignItems: "center",
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: "#12b76a",
                        }}
                    >
                        <HugeiconsIcon
                            icon={Tick02Icon}
                            size={15}
                            strokeWidth={2.4}
                        />
                        {mode == "add"
                            ? t("aw_vault_add_success")
                            : t("aw_vault_edit_success")}
                    </Stack>
                )}
                <FocusVisibleButton
                    color="secondary"
                    onClick={onCancel}
                    disabled={isSubmitting}
                    sx={(theme) => ({
                        ...secondaryButtonSx(theme),
                        ml: "auto",
                    })}
                >
                    {t("cancel")}
                </FocusVisibleButton>
                <FocusVisibleButton
                    color="primary"
                    type="submit"
                    disabled={!canSubmit}
                    sx={primaryButtonSx}
                >
                    {isSubmitting
                        ? t("aw_vault_submitting")
                        : mode == "add"
                          ? t("aw_vault_add_submit")
                          : t("aw_vault_edit_submit")}
                </FocusVisibleButton>
            </Stack>
        </Stack>
    );
};

/**
 * Which sources this entry is copied to.
 *
 * Three rules, each of them about not building a synchronisation chain:
 *
 * 1. An entry that came *from* an Ente source has no sync control at all. It
 *    already lives there; offering to "sync it to Ente" would be describing a
 *    copy of a copy.
 * 2. An entry cannot name the source it belongs to. That one is the origin, not
 *    a destination.
 * 3. A mirrored copy cannot name anything, and the form does not offer it: the
 *    copy is what a sync produces, so letting it sync again is the loop.
 *
 * The control is a multi-select list rather than a dropdown because the point is
 * that several sources can be ticked, and a select with checkboxes hides the
 * current answer behind a click.
 */
const SyncTargetsField: React.FC<{
    entry?: VaultEntry;
    targets: string[];
    disabled: boolean;
    onChange: (targets: string[]) => void;
}> = ({ entry, targets, disabled, onChange }) => {
    const isCopy = entry?.mirroredFromEntryId !== undefined;
    const fromEnte = entry?.origin === "ente" && entry.sourceId !== "kv";
    const candidates = getProviders().filter(
        (provider) =>
            provider.type === "ente" &&
            provider.id !== entry?.sourceId &&
            provider.id !== entry?.mirroredFromSourceId,
    );
    if (isCopy || fromEnte)
        return (
            <Stack sx={{ px: 2, pb: 2, gap: 0.5 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                    {t("aw_vault_sync_section")}
                </Typography>
                <Typography
                    sx={{ fontSize: 11.5, fontWeight: 500, color: "text.faint" }}
                >
                    {isCopy
                        ? t("aw_vault_sync_copy_note")
                        : t("aw_vault_sync_origin_note")}
                </Typography>
            </Stack>
        );
    return (
        <Stack sx={{ px: 2, pb: 2, gap: 1 }}>
            <Stack direction="row" sx={{ gap: 0.5, alignItems: "center" }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                    {t("aw_vault_sync_section")}
                </Typography>
                <InfoHint text={t("aw_vault_sync_section_hint")} />
            </Stack>
            {candidates.length == 0 ? (
                <Typography
                    sx={{ fontSize: 11.5, fontWeight: 500, color: "text.faint" }}
                >
                    {t("aw_vault_sync_no_targets")}
                </Typography>
            ) : (
                <Stack sx={{ gap: 0.5 }}>
                    {candidates.map((provider) => {
                        const checked = targets.includes(provider.id);
                        return (
                            <Box
                                component="label"
                                key={provider.id}
                                sx={(theme) => ({
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 1,
                                    minHeight: 40,
                                    px: 1,
                                    borderRadius: "10px",
                                    cursor: disabled ? "default" : "pointer",
                                    backgroundColor: checked
                                        ? "rgba(150, 16, 214, 0.07)"
                                        : "transparent",
                                    "&:hover": disabled
                                        ? undefined
                                        : { backgroundColor: "#f4f4f4" },
                                    ...theme.applyStyles("dark", {
                                        backgroundColor: checked
                                            ? "rgba(199, 108, 255, 0.14)"
                                            : "transparent",
                                        "&:hover": disabled
                                            ? undefined
                                            : { backgroundColor: "#242424" },
                                    }),
                                })}
                            >
                                <Checkbox
                                    size="small"
                                    disabled={disabled}
                                    checked={checked}
                                    onChange={(_, next) =>
                                        onChange(
                                            next
                                                ? [...targets, provider.id]
                                                : targets.filter(
                                                      (id) =>
                                                          id !== provider.id,
                                                  ),
                                        )
                                    }
                                />
                                <DataSourceIcon
                                    source="ente"
                                    size="inline"
                                    markSrc={sourceIconSrc(
                                        getUiSettings().sourceIcons?.[
                                            provider.id
                                        ],
                                    )}
                                />
                                <Typography
                                    noWrap
                                    sx={{ fontSize: 13, fontWeight: 600 }}
                                >
                                    {provider.displayName ||
                                        t("aw_source_ente")}
                                </Typography>
                            </Box>
                        );
                    })}
                </Stack>
            )}
        </Stack>
    );
};

interface AdvancedToggleProps {
    open: boolean;
    onToggle: () => void;
}

const AdvancedToggle: React.FC<AdvancedToggleProps> = ({ open, onToggle }) => (
    <Box
        component="button"
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        sx={(theme) => ({
            display: "flex",
            alignItems: "center",
            gap: 0.5,
            alignSelf: "flex-start",
            p: 0,
            border: "none",
            font: "inherit",
            fontSize: 12.5,
            fontWeight: 600,
            color: "text.muted",
            background: "transparent",
            cursor: "pointer",
            "&:hover": { color: "text.base" },
            "&:focus-visible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: 2,
            },
            ...theme.applyStyles("dark", { color: "text.faint" }),
        })}
    >
        <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={14}
            strokeWidth={2}
            style={{ transform: open ? "rotate(180deg)" : "none" }}
        />
        {open ? t("aw_vault_advanced_hide") : t("aw_vault_advanced_show")}
    </Box>
);

interface ChoiceFieldProps {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
}

/** Segmented control; three options at most, so a select would be heavier. */
const ChoiceField: React.FC<ChoiceFieldProps> = ({
    label,
    value,
    options,
    onChange,
}) => (
    <Stack sx={{ gap: 0.5, flex: 1, minWidth: 0 }}>
        <Typography
            sx={{ fontSize: 11.5, fontWeight: 600, color: "text.muted" }}
        >
            {label}
        </Typography>
        <Stack
            direction="row"
            sx={(theme) => ({
                gap: 0.5,
                p: 0.5,
                borderRadius: "9px",
                backgroundColor: islandControlLight,
                ...theme.applyStyles("dark", {
                    backgroundColor: islandControlDark,
                }),
            })}
        >
            {options.map((option) => {
                const selected = option.value == value;
                return (
                    <Box
                        component="button"
                        type="button"
                        key={option.value}
                        onClick={() => onChange(option.value)}
                        aria-pressed={selected}
                        sx={(theme) => ({
                            flex: 1,
                            height: 28,
                            border: "none",
                            borderRadius: "6px",
                            font: "inherit",
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: "pointer",
                            color: selected ? "text.base" : "text.muted",
                            backgroundColor: selected
                                ? islandSurfaceLight
                                : "transparent",
                            "&:focus-visible": {
                                outline: "2px solid",
                                outlineColor: "accent.main",
                                outlineOffset: 1,
                            },
                            ...theme.applyStyles("dark", {
                                backgroundColor: selected
                                    ? "#2b2b2b"
                                    : "transparent",
                            }),
                        })}
                    >
                        {option.label}
                    </Box>
                );
            })}
        </Stack>
    </Stack>
);

interface DuplicateNoticeProps {
    entry: VaultEntry;
    onContinue: () => void;
    onCancel: () => void;
}

/**
 * The duplicate question is asked before the write, not reported after it: a
 * second entry for the same account is almost always a mis-paste, but "almost"
 * is not "always", so continuing is allowed once the user has seen why.
 */
const DuplicateNotice: React.FC<DuplicateNoticeProps> = ({
    entry,
    onContinue,
    onCancel,
}) => (
    <Box
        role="alertdialog"
        aria-label={t("aw_vault_duplicate_title")}
        sx={(theme) => ({
            px: 2,
            py: 1.5,
            display: "flex",
            flexDirection: "column",
            gap: 1.25,
            backgroundColor: "rgba(247, 144, 9, 0.08)",
            ...theme.applyStyles("dark", {
                backgroundColor: "rgba(247, 144, 9, 0.14)",
            }),
        })}
    >
        <Stack sx={{ gap: 0.25 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                {t("aw_vault_duplicate_title")}
            </Typography>
            <Typography
                sx={{
                    fontSize: 12,
                    fontWeight: 500,
                    lineHeight: "18px",
                    color: "text.muted",
                }}
            >
                {t("aw_vault_duplicate_body", {
                    issuer: entry.issuer,
                    account: entry.account,
                })}
            </Typography>
        </Stack>
        <Stack direction="row" sx={{ gap: 1 }}>
            <FocusVisibleButton
                color="secondary"
                onClick={onCancel}
                sx={secondaryButtonSx}
            >
                {t("aw_vault_duplicate_cancel")}
            </FocusVisibleButton>
            <FocusVisibleButton
                color="secondary"
                onClick={onContinue}
                sx={secondaryButtonSx}
            >
                {t("aw_vault_duplicate_continue")}
            </FocusVisibleButton>
        </Stack>
    </Box>
);

const seedFields = (entry?: VaultEntry): VaultEntryFields =>
    entry
        ? {
              issuer: entry.issuer,
              account: entry.account,
              type: entry.type,
              digits: entry.digits,
              algorithm: entry.algorithm,
              period: entry.period,
              ...(entry.counter === undefined
                  ? {}
                  : { counter: entry.counter }),
              tags: [...(entry.tags ?? [])],
              note: entry.note ?? "",
              pinned: entry.pinned,
          }
        : {
              issuer: "",
              account: "",
              type: "totp",
              digits: 6,
              algorithm: "SHA1",
              period: 30,
              tags: [],
              note: "",
              pinned: false,
          };

const isAllDefault = (entry?: VaultEntry) =>
    !!entry &&
    entry.type == "totp" &&
    entry.digits == 6 &&
    entry.period == 30 &&
    entry.algorithm == "SHA1" &&
    !entry.tags?.length &&
    !entry.note &&
    !entry.pinned;

const parseFailureKey = (failure: VaultParseFailure) =>
    `aw_vault_uri_error_${failure}`;

const fieldSx = {
    "& .MuiFormHelperText-root": {
        mx: 0,
        mt: 0.5,
        fontSize: 11.5,
        fontWeight: 500,
        lineHeight: "16px",
    },
};

const tagPillSx = (theme: Theme) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 0.5,
    px: 1,
    height: 26,
    borderRadius: "7px",
    border: "1px solid",
    borderColor: "stroke.muted",
    font: "inherit",
    fontSize: 12,
    fontWeight: 600,
    color: "text.base",
    backgroundColor: "transparent",
    cursor: "pointer",
    "&:hover": { borderColor: "critical.main", color: "critical.main" },
    "&:focus-visible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 1,
    },
    ...theme.applyStyles("dark", { borderColor: "#3a3a3a" }),
});

const secondaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 1.75,
    flexShrink: 0,
    borderRadius: "9px",
    fontSize: 12.5,
    fontWeight: 700,
    color: "text.base",
    textTransform: "none",
    backgroundColor: islandControlLight,
    "&:hover": { backgroundColor: "#ececec" },
    "&.Mui-focusVisible": {
        outline: "2px solid",
        outlineColor: "accent.main",
        outlineOffset: 2,
    },
    ...theme.applyStyles("dark", {
        backgroundColor: "#262626",
        "&:hover": { backgroundColor: "#2f2f2f" },
    }),
});

const primaryButtonSx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 2,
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
