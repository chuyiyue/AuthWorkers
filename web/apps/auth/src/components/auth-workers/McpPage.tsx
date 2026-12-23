import {
    Add01Icon,
    CheckmarkCircle02Icon,
    Copy01Icon,
    Delete02Icon,
    Key01Icon,
    PencilEdit02Icon,
    PlugIcon,
    Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Checkbox,
    CircularProgress,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { EnteSwitch } from "ente-base/components/EnteSwitch";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useCallback, useEffect, useState } from "react";
import {
    accountMenuItemSx,
    accountMenuPaperSx,
    controlGap,
    controlHeight,
    controlIconSize,
    controlInnerRadius,
    controlInset,
    controlRadius,
} from "../auth-layout-styles";
import {
    createMCPCredential,
    deleteMCPCredential,
    getMCP,
    mcpEndpoint,
    setMCPEnabled,
    updateMCPCredential,
    type MCPAdminData,
    type MCPAuditEvent,
    type MCPCredential,
    type MCPCredentialInput,
    type MCPGrant,
    type MCPSource,
} from "./api";
import { backTargetFor } from "./navigation";
import { useAdminSession } from "./session";
import {
    AppButton,
    Card,
    Chip,
    EmptyState,
    InfoHint,
    ListIcon,
    ListRow,
    MotionKeyframes,
    Notice,
    PageShell,
    SectionHeader,
} from "./ui";

/**
 * MCP in settings: the switch, the credentials, their grants and the log.
 *
 * The token is the one value here that is shown exactly once: it is drawn in
 * the panel that appears after a create, and dropping the panel drops it. The
 * Worker keeps only its hash, so there is nothing to re-read even for an
 * administrator.
 */
const McpPage: React.FC = () => {
    const { state } = useAdminSession();
    const [data, setData] = useState<MCPAdminData | undefined>();
    const [loading, setLoading] = useState(true);
    const [failure, setFailure] = useState<string | undefined>();
    const [busy, setBusy] = useState<string | undefined>();
    /** The credential being created or edited, if the form is open. */
    const [form, setForm] = useState<
        | { mode: "create" }
        | { mode: "edit"; credential: MCPCredential }
        | undefined
    >();
    /** The one-time token, with the credential it belongs to. */
    const [token, setToken] = useState<
        { value: string; credential: MCPCredential } | undefined
    >();
    const [confirmingDelete, setConfirmingDelete] = useState<
        string | undefined
    >();

    const refresh = useCallback(async () => {
        try {
            setData(await getMCP());
            setFailure(undefined);
        } catch (e) {
            log.error("Could not read the MCP settings", e);
            setFailure(t("aw_mcp_failed"));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (state.status !== "signed-in") return;
        void refresh();
    }, [state.status, refresh]);

    if (state.status !== "signed-in") return null;

    const save = async (action: string, run: () => Promise<void>) => {
        setBusy(action);
        try {
            await run();
        } catch (e) {
            log.error("MCP action failed", e);
            setFailure(t("aw_mcp_failed"));
        } finally {
            setBusy(undefined);
        }
    };

    const toggle = (enabled: boolean) =>
        save("toggle", async () => {
            await setMCPEnabled(enabled);
            await refresh();
        });

    const submitForm = (input: MCPCredentialInput) =>
        save("form", async () => {
            if (form?.mode === "edit") {
                await updateMCPCredential(form.credential.id, input);
                setForm(undefined);
            } else {
                const created = await createMCPCredential(input);
                setForm(undefined);
                setToken({
                    value: created.token,
                    credential: created.credential,
                });
            }
            await refresh();
        });

    const remove = (credential: MCPCredential) =>
        save(`delete:${credential.id}`, async () => {
            await deleteMCPCredential(credential.id);
            setConfirmingDelete(undefined);
            // The one-time token panel belongs to a credential that may no
            // longer exist.
            if (token?.credential.id === credential.id) setToken(undefined);
            await refresh();
        });

    return (
        <PageShell
            title={t("aw_mcp_title")}
            backTo={backTargetFor("/mcp-settings")}
        >
            <MotionKeyframes />
            {failure && <Notice>{failure}</Notice>}

            <Card variant="plain">
                <ListRow
                    leading={<ListIcon icon={PlugIcon} />}
                    title={
                        <Stack
                            component="span"
                            direction="row"
                            sx={{ alignItems: "center", gap: 0.5 }}
                        >
                            {t("aw_mcp_enabled")}
                            <InfoHint text={t("aw_mcp_enabled_hint")} />
                        </Stack>
                    }
                    description={
                        data?.enabled
                            ? t("aw_mcp_credentials_count", {
                                  count: data.credentials.length,
                              })
                            : t("aw_mcp_off_note")
                    }
                    end={
                        <EnteSwitch
                            checked={data?.enabled ?? false}
                            disabled={!data || busy === "toggle"}
                            onChange={(event) =>
                                void toggle(event.target.checked)
                            }
                            slotProps={{
                                input: { "aria-label": t("aw_mcp_enabled") },
                            }}
                        />
                    }
                    last
                />
            </Card>

            {token && (
                <TokenPanel
                    token={token.value}
                    credential={token.credential}
                    onDone={() => setToken(undefined)}
                />
            )}

            <SectionHeader
                title={t("aw_mcp_credentials_title")}
                hint={t("aw_mcp_credentials_hint")}
                end={
                    !form && (
                        <AppButton
                            size="row"
                            tone="primary"
                            label={t("aw_mcp_new")}
                            startIcon={Add01Icon}
                            disabled={!data}
                            onClick={() => {
                                setToken(undefined);
                                setForm({ mode: "create" });
                            }}
                        />
                    )
                }
            />

            {form && (
                <CredentialForm
                    key={form.mode === "edit" ? form.credential.id : "create"}
                    sources={data?.sources ?? []}
                    maxNameLength={data?.limits.maxNameLength ?? 80}
                    maxExpiryDays={data?.limits.maxExpiryDays ?? 3650}
                    credential={
                        form.mode === "edit" ? form.credential : undefined
                    }
                    busy={busy === "form"}
                    onCancel={() => setForm(undefined)}
                    onSubmit={submitForm}
                />
            )}

            {loading && !data ? (
                <Card>
                    <Stack sx={{ alignItems: "center", py: 3 }}>
                        <CircularProgress size={20} />
                    </Stack>
                </Card>
            ) : data && !data.credentials.length ? (
                <Card>
                    <EmptyState
                        icon={Key01Icon}
                        title={t("aw_mcp_credentials_empty")}
                        compact
                    />
                </Card>
            ) : (
                <Card variant="plain">
                    {data?.credentials.map((credential, index) => (
                        <CredentialRow
                            key={credential.id}
                            credential={credential}
                            sources={data.sources}
                            last={index === data.credentials.length - 1}
                            busy={busy === `delete:${credential.id}`}
                            confirming={confirmingDelete === credential.id}
                            editing={
                                form?.mode === "edit" &&
                                form.credential.id === credential.id
                            }
                            onEdit={() => {
                                setToken(undefined);
                                setForm({ mode: "edit", credential });
                            }}
                            onAskDelete={() =>
                                setConfirmingDelete(credential.id)
                            }
                            onCancelDelete={() =>
                                setConfirmingDelete(undefined)
                            }
                            onDelete={() => void remove(credential)}
                        />
                    ))}
                </Card>
            )}

            <SectionHeader
                title={t("aw_mcp_audit_title")}
                hint={t("aw_mcp_audit_hint", {
                    days: data?.limits.auditRetentionDays ?? 90,
                })}
            />
            <Card variant="plain">
                {data?.audit.length ? (
                    data.audit.map((event, index) => (
                        <AuditRow
                            key={`${event.at}:${index}`}
                            event={event}
                            sourceName={sourceName(
                                data.sources,
                                event.sourceId,
                            )}
                            last={index === data.audit.length - 1}
                        />
                    ))
                ) : (
                    <EmptyState
                        icon={CheckmarkCircle02Icon}
                        title={t("aw_mcp_audit_empty")}
                        compact
                    />
                )}
            </Card>
        </PageShell>
    );
};

/** Where the credential's token goes: shown once, with the endpoint beside it. */
const TokenPanel: React.FC<{
    token: string;
    credential: MCPCredential;
    onDone: () => void;
}> = ({ token, credential, onDone }) => {
    const endpoint = mcpEndpoint();
    const [copied, setCopied] = useState<"token" | "endpoint" | undefined>();

    const copy = async (value: string, which: "token" | "endpoint") => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(which);
        } catch {
            setCopied(undefined);
        }
    };

    return (
        <Card sx={{ borderColor: "accent.main" }}>
            <Stack sx={{ gap: 1.25 }}>
                <SectionHeader
                    title={t("aw_mcp_token_title")}
                    end={
                        <AppButton
                            size="row"
                            label={t("aw_mcp_done")}
                            onClick={onDone}
                        />
                    }
                />
                <Typography variant="mini" sx={{ color: "critical.main" }}>
                    {t("aw_mcp_token_body")}
                </Typography>
                <Stack
                    direction={{ xs: "column", sm: "row" }}
                    sx={{ gap: controlGap }}
                >
                    <ReadOnlyValue value={token} label={credential.name} />
                    <AppButton
                        size="row"
                        label={
                            copied === "token"
                                ? t("aw_mcp_token_copied")
                                : t("aw_mcp_token_copy")
                        }
                        startIcon={Copy01Icon}
                        onClick={() => void copy(token, "token")}
                    />
                </Stack>
                <SectionHeader
                    title={t("aw_mcp_endpoint_title")}
                    hint={t("aw_mcp_endpoint_hint")}
                />
                <Stack direction={{ xs: "column", sm: "row" }} sx={{ gap: 1 }}>
                    <ReadOnlyValue value={endpoint} />
                    <AppButton
                        size="row"
                        label={t(
                            copied === "endpoint"
                                ? "aw_mcp_endpoint_copied"
                                : "aw_mcp_endpoint_copy",
                        )}
                        startIcon={Copy01Icon}
                        onClick={() => void copy(endpoint, "endpoint")}
                    />
                </Stack>
            </Stack>
        </Card>
    );
};

/** A value the user is meant to copy: selectable, monospaced, never truncated. */
const ReadOnlyValue: React.FC<{ value: string; label?: string }> = ({
    value,
    label,
}) => (
    <Stack
        component="output"
        sx={(theme) => ({
            flex: 1,
            minWidth: 0,
            px: 1.25,
            py: 0.75,
            borderRadius: 1,
            border: "1px solid",
            borderColor: "stroke.faint",
            backgroundColor: "rgba(0, 0, 0, 0.03)",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: theme.typography.mini.fontSize,
            lineHeight: theme.typography.mini.lineHeight,
            overflowWrap: "anywhere",
            userSelect: "all",
            ...theme.applyStyles("dark", {
                backgroundColor: "rgba(255, 255, 255, 0.05)",
            }),
        })}
    >
        {value}
        {label && (
            <Typography
                component="span"
                variant="mini"
                sx={{ color: "text.muted" }}
            >
                {label}
            </Typography>
        )}
    </Stack>
);

/** One stored credential: name, what it may read, and what has happened to it. */
const CredentialRow: React.FC<{
    credential: MCPCredential;
    sources: MCPSource[];
    last: boolean;
    busy: boolean;
    confirming: boolean;
    editing: boolean;
    onEdit: () => void;
    onAskDelete: () => void;
    onCancelDelete: () => void;
    onDelete: () => void;
}> = ({
    credential,
    sources,
    last,
    busy,
    confirming,
    editing,
    onEdit,
    onAskDelete,
    onCancelDelete,
    onDelete,
}) => {
    const expired =
        credential.expiresAt !== undefined &&
        credential.expiresAt <= Date.now();
    return (
        <ListRow
            last={last}
            sx={wrappingRowSx}
            leading={<ListIcon icon={Key01Icon} />}
            title={credential.name}
            description={grantSummary(credential.grants, sources)}
            end={
                expired ? (
                    <Chip tone="critical" label={t("aw_mcp_expired")} />
                ) : credential.lastUsedAt ? (
                    <Chip
                        tone="neutral"
                        label={t("aw_mcp_last_used", {
                            time: shortTime(credential.lastUsedAt),
                        })}
                    />
                ) : (
                    <Chip tone="neutral" label={t("aw_mcp_never_used")} />
                )
            }
            actions={
                confirming ? (
                    <>
                        <Typography
                            variant="mini"
                            sx={{
                                color: "critical.main",
                                overflowWrap: "anywhere",
                            }}
                        >
                            {t("aw_mcp_delete_confirm", {
                                name: credential.name,
                            })}
                        </Typography>
                        <AppButton
                            size="row"
                            tone="danger"
                            label={t("aw_mcp_delete")}
                            busy={busy}
                            onClick={onDelete}
                        />
                        <AppButton
                            size="row"
                            label={t("aw_mcp_cancel")}
                            onClick={onCancelDelete}
                        />
                    </>
                ) : (
                    <>
                        <AppButton
                            size="row"
                            label={t("aw_mcp_edit")}
                            startIcon={PencilEdit02Icon}
                            disabled={editing}
                            onClick={onEdit}
                        />
                        <AppButton
                            size="row"
                            tone="danger"
                            iconOnly
                            label={t("aw_mcp_delete")}
                            startIcon={Delete02Icon}
                            onClick={onAskDelete}
                        />
                    </>
                )
            }
            detail={
                <Typography
                    variant="mini"
                    sx={{ color: "text.muted", overflowWrap: "anywhere" }}
                >
                    {t("aw_mcp_created", {
                        time: shortTime(credential.createdAt),
                    })}
                    {credential.expiresAt !== undefined &&
                        ` · ${t("aw_mcp_expires", { time: shortTime(credential.expiresAt) })}`}
                </Typography>
            }
        />
    );
};

/**
 * The create/edit form: a name, an expiry and one row per data source.
 *
 * Each source is one of three states — off, all, by tag — and "by tag" opens
 * the source's tags as checkboxes plus the include-untagged switch. The state is
 * a segmented control because the choice is exclusive and has to be visible at a
 * glance, which a dropdown hides.
 */
const CredentialForm: React.FC<{
    sources: MCPSource[];
    credential?: MCPCredential;
    maxNameLength: number;
    maxExpiryDays: number;
    busy: boolean;
    onCancel: () => void;
    onSubmit: (input: MCPCredentialInput) => void;
}> = ({
    sources,
    credential,
    maxNameLength,
    maxExpiryDays,
    busy,
    onCancel,
    onSubmit,
}) => {
    const [name, setName] = useState(credential?.name ?? "");
    const [expiryDays, setExpiryDays] = useState<number | undefined>(
        credential?.expiresAt
            ? Math.max(
                  1,
                  Math.ceil((credential.expiresAt - Date.now()) / 86_400_000),
              )
            : undefined,
    );
    const [grants, setGrants] = useState<MCPGrant[]>(credential?.grants ?? []);
    const [touched, setTouched] = useState(false);

    const grantOf = (sourceId: string) =>
        grants.find((grant) => grant.sourceId === sourceId);
    const setSource = (source: MCPSource, next: MCPGrant | undefined) =>
        setGrants((current) => [
            ...current.filter((grant) => grant.sourceId !== source.sourceId),
            ...(next ? [next] : []),
        ]);

    const nameError = !name.trim() ? t("aw_mcp_name_required") : undefined;
    const grantError = !grants.length ? t("aw_mcp_grants_required") : undefined;
    const canSubmit = !nameError && !grantError && !busy;

    return (
        <Card>
            <Stack sx={{ gap: 2 }}>
                <SectionHeader
                    title={t(
                        credential
                            ? "aw_mcp_form_edit_title"
                            : "aw_mcp_form_create_title",
                    )}
                />

                <Stack
                    direction={{ xs: "column", sm: "row" }}
                    sx={{ gap: controlGap }}
                >
                    <TextField
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        onBlur={() => setTouched(true)}
                        id="mcp-name"
                        label={t("aw_mcp_name")}
                        placeholder={t("aw_mcp_name_placeholder")}
                        size="small"
                        margin="none"
                        fullWidth
                        required
                        error={touched && !!nameError}
                        helperText={touched ? nameError : undefined}
                        slotProps={{
                            inputLabel: { shrink: true },
                            htmlInput: {
                                maxLength: maxNameLength,
                                spellCheck: false,
                            },
                        }}
                        sx={fieldSx}
                    />
                    <ExpiryChoice
                        value={expiryDays}
                        max={maxExpiryDays}
                        onChange={setExpiryDays}
                    />
                </Stack>

                <Stack sx={{ gap: controlGap }}>
                    <SectionHeader title={t("aw_mcp_grants_title")} />
                    {!sources.length ? (
                        <Typography
                            variant="small"
                            sx={{ color: "text.muted" }}
                        >
                            {t("aw_mcp_grants_empty")}
                        </Typography>
                    ) : (
                        <Stack sx={{ gap: 1 }}>
                            {sources.map((source) => (
                                <SourceGrant
                                    key={source.sourceId}
                                    source={source}
                                    grant={grantOf(source.sourceId)}
                                    onChange={(next) => setSource(source, next)}
                                />
                            ))}
                        </Stack>
                    )}

                    {touched && grantError && (
                        <Typography
                            variant="mini"
                            sx={{ color: "critical.main" }}
                            role="alert"
                        >
                            {grantError}
                        </Typography>
                    )}
                </Stack>

                <Stack
                    sx={{
                        alignSelf: "flex-end",
                        display: "grid",
                        gridAutoFlow: "column",
                        gridAutoColumns: "1fr",
                        gap: controlGap,
                    }}
                >
                    <AppButton
                        size="page"
                        label={t("aw_mcp_cancel")}
                        onClick={onCancel}
                        disabled={busy}
                    />
                    <AppButton
                        size="page"
                        tone="primary"
                        label={
                            credential ? t("aw_mcp_save") : t("aw_mcp_create")
                        }
                        busy={busy || undefined}
                        disabled={!canSubmit}
                        onClick={() => {
                            setTouched(true);
                            if (!canSubmit) return;
                            onSubmit({
                                name: name.trim(),
                                grants,
                                ...(expiryDays !== undefined && {
                                    expiresInDays: expiryDays,
                                }),
                            });
                        }}
                    />
                </Stack>
            </Stack>
        </Card>
    );
};

/** `Never`, or one of a few fixed lifetimes — a dropdown, not a free number. */
const EXPIRY_CHOICES = [7, 30, 90, 365] as const;

const ExpiryChoice: React.FC<{
    value: number | undefined;
    max: number;
    onChange: (value: number | undefined) => void;
}> = ({ value, max, onChange }) => {
    const label = (days: number | undefined) =>
        days === undefined
            ? t("aw_mcp_expiry_never")
            : t("aw_mcp_expiry_days", { count: days });
    return (
        <TextField
            select
            id="mcp-expiry"
            label={t("aw_mcp_expiry")}
            size="small"
            margin="none"
            fullWidth
            value={value ?? ""}
            onChange={(event) =>
                onChange(
                    event.target.value === ""
                        ? undefined
                        : Number(event.target.value),
                )
            }
            slotProps={{
                inputLabel: { shrink: true },
                select: {
                    displayEmpty: true,
                    renderValue: () => label(value),
                    MenuProps: {
                        anchorOrigin: {
                            vertical: "bottom",
                            horizontal: "left",
                        },
                        transformOrigin: {
                            vertical: "top",
                            horizontal: "left",
                        },
                        slotProps: { paper: { sx: accountMenuPaperSx } },
                    },
                },
            }}
            sx={fieldSx}
        >
            {[undefined, ...EXPIRY_CHOICES.filter((days) => days <= max)].map(
                (days) => (
                    <MenuItem
                        key={days ?? "never"}
                        value={days ?? ""}
                        sx={{
                            ...accountMenuItemSx,
                            justifyContent: "space-between",
                            gap: controlGap,
                        }}
                    >
                        <Typography variant="small">{label(days)}</Typography>
                        {value === days && (
                            <HugeiconsIcon
                                icon={Tick02Icon}
                                size={controlIconSize}
                                aria-hidden
                            />
                        )}
                    </MenuItem>
                ),
            )}
            {value !== undefined &&
                !EXPIRY_CHOICES.some(
                    (days) => days === value && days <= max,
                ) && (
                    <MenuItem value={value} sx={{ display: "none" }}>
                        {label(value)}
                    </MenuItem>
                )}
        </TextField>
    );
};

/** One data source in the grant editor: off, all, or a chosen set of tags. */
const SourceGrant: React.FC<{
    source: MCPSource;
    grant: MCPGrant | undefined;
    onChange: (grant: MCPGrant | undefined) => void;
}> = ({ source, grant, onChange }) => {
    const mode = grant?.mode ?? "off";
    return (
        <Stack
            sx={(theme) => ({
                gap: 1,
                p: { xs: 1, sm: 1.25 },
                borderRadius: 1,
                border: "1px solid",
                borderColor: "stroke.faint",
                ...theme.applyStyles("dark", {
                    backgroundColor: "rgba(255,255,255,0.02)",
                }),
            })}
        >
            <Stack
                direction="row"
                sx={{ gap: controlGap, alignItems: "center", flexWrap: "wrap" }}
            >
                <Stack
                    sx={{
                        flex: "1 1 112px",
                        minWidth: 0,
                        minHeight: controlHeight,
                        justifyContent: "center",
                        overflowWrap: "anywhere",
                    }}
                >
                    <Typography
                        sx={{
                            typography: { xs: "mini", sm: "small" },
                            fontWeight: "medium",
                        }}
                    >
                        {displaySourceName(source)}
                    </Typography>
                    <Typography variant="mini" sx={{ color: "text.muted" }}>
                        {source.readable
                            ? t("aw_mcp_source_count", {
                                  count: source.entryCount,
                              })
                            : t("aw_mcp_source_unreadable")}
                    </Typography>
                </Stack>
                <SourceModeChoice
                    value={mode}
                    disabled={!source.readable}
                    onChange={(next) => {
                        if (next === "off") return onChange(undefined);
                        if (next === "all")
                            return onChange({
                                sourceId: source.sourceId,
                                mode: "all",
                            });
                        onChange({
                            sourceId: source.sourceId,
                            mode: "tags",
                            tags: grant?.tags?.length
                                ? grant.tags
                                : source.tags.slice(0, 1),
                            includeUntagged: grant?.includeUntagged ?? false,
                        });
                    }}
                />
            </Stack>
            {mode === "tags" && grant?.mode === "tags" && (
                <Stack sx={{ gap: 0.75 }}>
                    {!source.tags.length ? (
                        <Typography variant="mini" sx={{ color: "text.muted" }}>
                            {t("aw_mcp_no_tags")}
                        </Typography>
                    ) : (
                        <Stack
                            direction="row"
                            sx={{ flexWrap: "wrap", gap: 0.75 }}
                        >
                            {source.tags.map((tag) => {
                                const selected =
                                    grant.tags?.includes(tag) ?? false;
                                return (
                                    <TagToggle
                                        key={tag}
                                        tag={tag}
                                        selected={selected}
                                        onChange={(next) =>
                                            onChange({
                                                ...grant,
                                                tags: next
                                                    ? [
                                                          ...(grant.tags ?? []),
                                                          tag,
                                                      ]
                                                    : (grant.tags ?? []).filter(
                                                          (value) =>
                                                              value !== tag,
                                                      ),
                                            })
                                        }
                                    />
                                );
                            })}
                        </Stack>
                    )}
                    <Stack
                        direction="row"
                        sx={{ alignItems: "center", gap: 0.5 }}
                    >
                        <Checkbox
                            size="small"
                            checked={grant.includeUntagged === true}
                            onChange={(_, next) =>
                                onChange({ ...grant, includeUntagged: next })
                            }
                            slotProps={{
                                input: { "aria-label": t("aw_mcp_untagged") },
                            }}
                        />
                        <Typography variant="mini">
                            {t("aw_mcp_untagged")}
                        </Typography>
                    </Stack>
                </Stack>
            )}
        </Stack>
    );
};

/** A tag as a real checkbox: pressed means the tag is inside the grant. */
const TagToggle: React.FC<{
    tag: string;
    selected: boolean;
    onChange: (selected: boolean) => void;
}> = ({ tag, selected, onChange }) => (
    <Stack
        component="label"
        direction="row"
        sx={(theme) => ({
            alignItems: "center",
            gap: 0.5,
            pl: 0.5,
            pr: 1,
            minWidth: 0,
            minHeight: controlHeight - controlInset * 2,
            borderRadius: "999px",
            cursor: "pointer",
            border: "1px solid",
            borderColor: selected ? "accent.main" : "stroke.faint",
            backgroundColor: selected
                ? "rgba(150, 16, 214, 0.08)"
                : "transparent",
            "&:active": { bgcolor: "action.selected" },
            "&:focus-within": {
                outline: "2px solid",
                outlineColor: "accent.main",
            },
            ...theme.applyStyles("dark", {
                backgroundColor: selected
                    ? "rgba(199, 108, 255, 0.16)"
                    : "transparent",
            }),
        })}
    >
        <Checkbox
            size="small"
            checked={selected}
            onChange={(_, next) => onChange(next)}
            slotProps={{ input: { "aria-label": tag } }}
            sx={{ p: 0.25 }}
        />
        <Typography variant="mini" sx={{ overflowWrap: "anywhere" }}>
            {tag}
        </Typography>
    </Stack>
);

const SourceModeChoice: React.FC<{
    value: "off" | "all" | "tags";
    disabled: boolean;
    onChange: (value: "off" | "all" | "tags") => void;
}> = ({ value, disabled, onChange }) => {
    const options = [
        { value: "off" as const, label: t("aw_mcp_source_off") },
        { value: "all" as const, label: t("aw_mcp_source_all") },
        { value: "tags" as const, label: t("aw_mcp_source_tags") },
    ];
    return (
        <Stack
            direction="row"
            role="radiogroup"
            aria-label={t("aw_mcp_grants_title")}
            sx={(theme) => ({
                flexShrink: 0,
                gap: { xs: 0, sm: 0.5 },
                p: `${controlInset}px`,
                borderRadius: controlRadius,
                backgroundColor: "rgba(0, 0, 0, 0.05)",
                ...theme.applyStyles("dark", {
                    backgroundColor: "rgba(255, 255, 255, 0.07)",
                }),
            })}
        >
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <Stack
                        component="button"
                        type="button"
                        key={option.value}
                        role="radio"
                        aria-checked={selected}
                        disabled={disabled}
                        onClick={() => onChange(option.value)}
                        sx={(theme) => ({
                            border: 0,
                            borderRadius: controlInnerRadius,
                            height: controlHeight - controlInset * 2,
                            px: { xs: 0.5, sm: 1 },
                            ...theme.typography.mini,
                            fontWeight: "medium",
                            whiteSpace: "nowrap",
                            justifyContent: "center",
                            cursor: disabled ? "not-allowed" : "pointer",
                            color: selected ? "text.base" : "text.muted",
                            backgroundColor: selected
                                ? "background.default"
                                : "transparent",
                            "&:enabled:hover": { bgcolor: "action.hover" },
                            "&:enabled:active": { bgcolor: "action.selected" },
                            "&:focus-visible": {
                                outline: "2px solid",
                                outlineColor: "accent.main",
                            },
                            ...theme.applyStyles("dark", {
                                backgroundColor: selected
                                    ? "#2b2b2b"
                                    : "transparent",
                            }),
                        })}
                    >
                        {option.label}
                    </Stack>
                );
            })}
        </Stack>
    );
};

/** One line of the access log: when, which credential, what, and the result. */
const AuditRow: React.FC<{
    event: MCPAuditEvent;
    sourceName?: string;
    last: boolean;
}> = ({ event, sourceName, last }) => (
    <ListRow
        last={last}
        sx={wrappingRowSx}
        title={t(toolLabel(event.tool))}
        description={[
            event.credentialName || t("aw_mcp_admin"),
            event.issuer,
            sourceName,
        ]
            .filter(Boolean)
            .join(" · ")}
        end={
            <Chip
                tone={
                    event.result === "ok"
                        ? "success"
                        : event.result === "denied"
                          ? "warning"
                          : "critical"
                }
                label={t(`aw_mcp_audit_${event.result}`)}
            />
        }
        detail={
            <Typography
                variant="mini"
                sx={{ color: "text.muted", overflowWrap: "anywhere" }}
            >
                {shortTime(event.at)}
                {event.account && ` · ${event.account}`}
                {detailReason(event) && ` · ${detailReason(event)}`}
            </Typography>
        }
    />
);

const AUDIT_TOOLS = new Set([
    "list_sources",
    "list_tags",
    "list_entries",
    "get_code",
    "initialize",
    "tools/list",
    "ping",
    "request",
    "mcp.enable",
    "mcp.disable",
    "mcp.credential.create",
    "mcp.credential.update",
    "mcp.credential.delete",
]);

/** The i18n key of a tool's name; a tool this build does not know reads "Other". */
const toolLabel = (tool: string) =>
    AUDIT_TOOLS.has(tool)
        ? `aw_mcp_tool_${tool.replace(/[./]/g, "_")}`
        : "aw_mcp_audit_unknown_tool";

/**
 * Why a call was refused, as a phrase.
 *
 * The Worker logs a category, never an argument's value, so each category has a
 * short wording of its own. `entries:<n>` is the one success that carries a
 * reason: the size of a page, which is a count and not a category, so it is not
 * shown at all. A category this build does not know is dropped rather than
 * drawn as a code — the row still names the tool and the verdict.
 */
const AUDIT_REASONS = new Set([
    "disabled",
    "credential",
    "rate_limited",
    "unknown_tool",
    "invalid_params",
    "not_found",
    "unsupported_entry",
    "vault_unavailable",
    "audit_unavailable",
]);

/** The reason line for an event, or `undefined` when there is nothing to say. */
const detailReason = (event: MCPAuditEvent) =>
    !event.reason || event.entryId || !AUDIT_REASONS.has(event.reason)
        ? undefined
        : t(`aw_mcp_audit_reason_${event.reason}`);

/** What a credential may read, in one line: the summary under its name. */
const grantSummary = (grants: MCPGrant[], sources: MCPSource[]) => {
    if (!grants.length) return t("aw_mcp_grant_none");
    return grants
        .map((grant) => {
            const name = sourceName(sources, grant.sourceId) ?? grant.sourceId;
            return grant.mode === "all"
                ? `${name} · ${t("aw_mcp_grant_all")}`
                : `${name} · ${t("aw_mcp_grant_tags", {
                      tags: (grant.tags ?? []).join(", "),
                  })}`;
        })
        .join("   ");
};

const displaySourceName = (source: MCPSource) =>
    source.type === "kv" && source.name === "Vault"
        ? t("aw_datasource_kv_name")
        : source.name;

const sourceName = (sources: MCPSource[], sourceId?: string) => {
    const source = sources.find((entry) => entry.sourceId === sourceId);
    return source && displaySourceName(source);
};

/** A short, locale-aware stamp: the settings screen shows minutes, not ISO. */
const shortTime = (at: number) =>
    new Date(at).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });

const wrappingRowSx = {
    "& .MuiTypography-noWrap": {
        whiteSpace: "normal",
        overflowWrap: "anywhere",
    },
};

const fieldSx = {
    minWidth: 0,
    "& .MuiFilledInput-root": { height: 44, typography: "small" },
    "&& .MuiFilledInput-input": {
        height: "1lh",
        minHeight: 0,
        pt: "20px",
        pb: "7px",
    },
    "& .MuiInputLabel-root": { typography: "small" },
    "& .MuiFormHelperText-root": { mx: 0, mt: 0.5, typography: "mini" },
};

export default McpPage;
