import {
    allTags,
    entryMatchesQuery,
    sortVaultEntries,
} from "@/services/auth-workers/vault/otpauth";
import type { VaultEntry } from "@/services/auth-workers/vault/types";
import {
    advanceHotpCounter,
    deleteVaultEntry,
    getVaultStatusIfAvailable,
    isUnlocked,
    lock,
    prepareVault,
    updateVaultEntry,
    type VaultEntryInput,
    type VaultStatus,
} from "@/services/auth-workers/vault/ui-session";
import {
    addEntry,
    confirmEnteTargetChange,
    getEntries,
    getProviders,
    getTrashedEntries,
    hasPendingPassword,
    purgeEntry,
    restoreEntry,
    setSyncTargetSourceId,
    setSyncWithEnte,
    waitForEnteRestoration,
} from "@/services/auth-workers/vault/vault-session";
import { Add01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    Button,
    InputBase,
    Stack,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { groundDark, groundLight } from "../AuthLayout";
import { AppNav } from "./AppNav";
import { BrandLogo } from "./BrandLogo";
import { BrandWordmark } from "./BrandWordmark";
import { TagChip } from "./DataSourceIdentity";
import { SettingsMenu } from "./primitives";
import { useAdminLogout } from "./session";
import { SourceFilter } from "./SourceFilter";
import { VaultCodeCard } from "./VaultCodeCard";
import { VaultEmptyState } from "./VaultEmptyState";
import { VaultEntryForm, type VaultFormSubmission } from "./VaultEntryForm";
import { VaultSyncControls } from "./VaultSyncControls";
import { VaultLocked, VaultNotInitialized } from "./VaultUnlock";

type View = "loading" | "uninitialized" | "locked" | "list";

const VaultPage: React.FC = () => {
    const router = useRouter();
    const { logout } = useAdminLogout();
    const [view, setView] = useState<View>("loading");
    const [, setStatus] = useState<VaultStatus | undefined>();
    const [unlockFailed, setUnlockFailed] = useState(false);
    const [entries, setEntries] = useState<VaultEntry[]>([]);
    const [loadError, setLoadError] = useState(false);
    const [section, setSection] = useState<"codes" | "trash" | "sync">("codes");
    const [query, setQuery] = useState("");
    const [sourceFilter, setSourceFilter] = useState("all");
    const [selectedTag, setSelectedTag] = useState<string>();
    const [form, setForm] = useState<
        | { mode: "closed" }
        | { mode: "add" }
        | { mode: "edit"; entry: VaultEntry }
    >({ mode: "closed" });
    const [submission, setSubmission] = useState<VaultFormSubmission>({
        status: "idle",
    });
    const [pendingDelete, setPendingDelete] = useState<VaultEntry>();
    const [advancingId, setAdvancingId] = useState<string>();
    const [banner, setBanner] = useState<
        { tone: "ok" | "error"; text: string } | undefined
    >();

    const loadEntries = useCallback(async () => {
        setLoadError(false);
        try {
            setEntries(getEntries());
            await waitForEnteRestoration();
            setEntries(getEntries());
        } catch (e) {
            log.error("Failed to read vault entries", e);
            setLoadError(true);
        }
    }, []);

    // First paint: status, then either unlock with the handed-over password or
    // show the prompt.
    useEffect(() => {
        let cancelled = false;
        const run = async () => {
            try {
                const prepared = await prepareVault();
                if (cancelled) return;
                setStatus(prepared.status);
                setUnlockFailed(prepared.unlockFailed);
                if (!prepared.status?.initialized) {
                    setView("uninitialized");
                    return;
                }
                setView(
                    prepared.unlockFailed || !prepared.alreadyUnlocked
                        ? "locked"
                        : "list",
                );
                if (prepared.alreadyUnlocked) void loadEntries();
            } catch (e) {
                log.error("Failed to read vault status", e);
                if (!cancelled) setView("locked");
            }
        };
        void run();
        return () => {
            cancelled = true;
        };
    }, [loadEntries]);

    const onCreated = useCallback(async () => {
        const next = await getVaultStatusIfAvailable();
        setStatus(next);
        setView("list");
        void loadEntries();
    }, [loadEntries]);

    const submitEntry = useCallback(
        async (input: VaultEntryInput, sync: boolean, target?: string) => {
            const password = isUnlocked();
            if (!password) {
                setSubmission({
                    status: "failed",
                    message: t("aw_vault_error_locked"),
                });
                return;
            }
            setSubmission({ status: "submitting" });
            try {
                if (form.mode == "edit") {
                    let saved = await updateVaultEntry(form.entry.id, input);
                    const oldTarget = saved.syncTargetSourceId;
                    const changedTarget = oldTarget !== target;
                    const needsChoice =
                        saved.enteEntityId &&
                        (changedTarget || (saved.syncWithEnte && !sync));
                    const choice =
                        needsChoice && window.confirm(t("aw_vault_sync_detach"))
                            ? "trash"
                            : "keep";
                    if (changedTarget && sync) {
                        saved = await setSyncTargetSourceId(saved.id, target);
                        if (
                            oldTarget &&
                            saved.retiredEnteLinks?.some(
                                (link) => link.sourceId === oldTarget,
                            )
                        ) {
                            saved = await confirmEnteTargetChange(
                                saved.id,
                                oldTarget,
                                choice,
                            );
                        }
                    }
                    if (saved.syncWithEnte !== sync) {
                        saved = await setSyncWithEnte(
                            saved.id,
                            sync,
                            !sync && saved.enteEntityId ? choice : undefined,
                        );
                    }
                    setEntries((current) =>
                        current.map((entry) =>
                            entry.id == saved.id ? saved : entry,
                        ),
                    );
                    setBanner({ tone: "ok", text: t("aw_vault_edit_success") });
                } else {
                    const saved = await addEntry(input, sync, target);
                    setEntries((current) => [...current, saved]);
                    setBanner({ tone: "ok", text: t("aw_vault_add_success") });
                }
                setSubmission({ status: "success" });
                setForm({ mode: "closed" });
            } catch (e) {
                setEntries(getEntries());
                log.error("Failed to save vault entry", e);
                setSubmission({
                    status: "failed",
                    message: conflictMessage(e, t),
                });
            }
        },
        [form],
    );

    const removeEntry = useCallback(async (entry: VaultEntry) => {
        const password = isUnlocked();
        setPendingDelete(undefined);
        if (!password) {
            setBanner({ tone: "error", text: t("aw_vault_error_locked") });
            return;
        }
        try {
            await deleteVaultEntry(entry.id);
            setEntries((current) =>
                current.filter((row) => row.id != entry.id),
            );
            setBanner({ tone: "ok", text: t("aw_vault_delete_success") });
        } catch (e) {
            log.error("Failed to delete vault entry", e);
            setBanner({ tone: "error", text: conflictMessage(e, t) });
        }
    }, []);

    const togglePin = useCallback(async (entry: VaultEntry) => {
        const password = isUnlocked();
        if (!password) {
            setBanner({ tone: "error", text: t("aw_vault_error_locked") });
            return;
        }
        try {
            const saved = await updateVaultEntry(entry.id, {
                ...entry,
                pinned: !entry.pinned,
            });
            setEntries((current) =>
                current.map((row) => (row.id == saved.id ? saved : row)),
            );
        } catch (e) {
            log.error("Failed to pin vault entry", e);
            setBanner({ tone: "error", text: conflictMessage(e, t) });
        }
    }, []);

    const advanceCounter = useCallback(async (entry: VaultEntry) => {
        const password = isUnlocked();
        if (!password) {
            setBanner({ tone: "error", text: t("aw_vault_error_locked") });
            return;
        }
        setAdvancingId(entry.id);
        try {
            // The Worker increments and persists; the card then renders the
            // code for the counter it returned, so a reload cannot repeat it.
            const saved = await advanceHotpCounter(entry.id);
            setEntries((current) =>
                current.map((row) => (row.id == saved.id ? saved : row)),
            );
        } catch (e) {
            log.error("Failed to advance HOTP counter", e);
            setBanner({ tone: "error", text: conflictMessage(e, t) });
        } finally {
            setAdvancingId(undefined);
        }
    }, []);

    useEffect(() => {
        if (!banner) return;
        const timeout = setTimeout(() => setBanner(undefined), 3000);
        return () => clearTimeout(timeout);
    }, [banner]);

    const tags = useMemo(() => allTags(entries), [entries]);
    const visible = useMemo(
        () =>
            sortVaultEntries(
                entries.filter(
                    (entry) =>
                        (sourceFilter === "all" ||
                            entry.sourceId === sourceFilter) &&
                        entryMatchesQuery(entry, query) &&
                        (!selectedTag || entry.tags?.includes(selectedTag)),
                ),
            ),
        [entries, query, selectedTag, sourceFilter],
    );

    const timeOffset = 0;

    return (
        <Stack
            sx={(theme) => ({
                minHeight: "100svh",
                backgroundColor: groundLight,
                ...theme.applyStyles("dark", { backgroundColor: groundDark }),
            })}
        >
            <Stack
                sx={(theme) => ({
                    width: "100%",
                    maxWidth: 1280,
                    mx: "auto",
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    px: { xs: 0, sm: 3 },
                    pb: { xs: 3, sm: 4 },
                    [theme.breakpoints.up("sm")]: { pt: 1 },
                })}
            >
                <VaultToolbar
                    onAdd={() => {
                        setSection("codes");
                        setForm({ mode: "add" });
                    }}
                    onSettings={() => void router.push("/settings")}
                    onLogout={() => {
                        lock();
                        void logout();
                    }}
                />
                <AppNav pathname="/vault" />
                <Stack
                    component="main"
                    sx={(theme) => ({
                        width: "100%",
                        px: { xs: 2, sm: 0 },
                        gap: 1.5,
                        ...(form.mode != "closed" && {
                            maxWidth: 720,
                            mx: "auto",
                        }),
                        ...(view != "list" && { maxWidth: 720, mx: "auto" }),
                        [theme.breakpoints.up("sm")]: { borderRadius: "20px" },
                    })}
                >
                    {view == "loading" ? (
                        <VaultLoading />
                    ) : view == "uninitialized" ? (
                        <VaultNotInitialized
                            adminPasswordAvailable={hasPendingPassword()}
                            onCreated={() => void onCreated()}
                        />
                    ) : view == "locked" ? (
                        <VaultLocked
                            warnVaultPasswordDiffers={unlockFailed}
                            onUnlocked={() => {
                                setUnlockFailed(false);
                                setView("list");
                                void loadEntries();
                            }}
                        />
                    ) : form.mode != "closed" ? (
                        <VaultEntryForm
                            mode={form.mode}
                            {...(form.mode == "edit"
                                ? { entry: form.entry }
                                : {})}
                            entries={entries}
                            submission={submission}
                            onSubmit={(input, sync, target) =>
                                void submitEntry(input, sync, target)
                            }
                            onCancel={() => {
                                setForm({ mode: "closed" });
                                setSubmission({ status: "idle" });
                            }}
                        />
                    ) : (
                        <>
                            {loadError && (
                                <Box
                                    role="alert"
                                    sx={(theme) => ({
                                        px: 1.5,
                                        py: 1,
                                        borderRadius: "10px",
                                        fontSize: 12.5,
                                        fontWeight: 500,
                                        color: "critical.main",
                                        backgroundColor:
                                            "rgba(220, 38, 38, 0.08)",
                                        ...theme.applyStyles("dark", {
                                            backgroundColor:
                                                "rgba(248, 113, 113, 0.14)",
                                        }),
                                    })}
                                >
                                    {t("aw_vault_load_error")}
                                </Box>
                            )}
                            {/* Screen-level switches inside the vault, not app
                                destinations: the nav bars carry the latter. */}
                            <Stack direction="row" sx={{ gap: 1 }}>
                                <SectionTab
                                    label={t("aw_vault_codes_tab")}
                                    selected={section == "codes"}
                                    onClick={() => setSection("codes")}
                                />
                                <SectionTab
                                    label={t("aw_vault_trash")}
                                    selected={section == "trash"}
                                    onClick={() => setSection("trash")}
                                />
                                <SectionTab
                                    label={t("aw_vault_sync_now")}
                                    selected={section == "sync"}
                                    onClick={() => setSection("sync")}
                                />
                            </Stack>
                            {section === "sync" ? (
                                <VaultSyncControls
                                    onChange={() => void loadEntries()}
                                />
                            ) : section === "trash" ? (
                                <Stack sx={{ gap: 1 }}>
                                    {getTrashedEntries().map((entry) => (
                                        <Stack
                                            key={entry.id}
                                            direction="row"
                                            sx={{
                                                flexWrap: "wrap",
                                                alignItems: "center",
                                            }}
                                        >
                                            <Typography sx={{ flex: 1 }}>
                                                {entry.issuer} · {entry.account}
                                            </Typography>
                                            <Button
                                                onClick={() =>
                                                    void restoreEntry(entry.id)
                                                        .then(loadEntries)
                                                        .catch(
                                                            (error: unknown) =>
                                                                setBanner({
                                                                    tone: "error",
                                                                    text: conflictMessage(
                                                                        error,
                                                                        t,
                                                                    ),
                                                                }),
                                                        )
                                                }
                                            >
                                                {t("aw_vault_restore")}
                                            </Button>
                                            <Button
                                                sx={{ color: "critical.main" }}
                                                onClick={() => {
                                                    if (
                                                        window.confirm(
                                                            t(
                                                                "aw_vault_purge_confirm",
                                                            ),
                                                        )
                                                    )
                                                        void purgeEntry(
                                                            entry.id,
                                                        )
                                                            .then(loadEntries)
                                                            .catch(
                                                                (
                                                                    error: unknown,
                                                                ) =>
                                                                    setBanner({
                                                                        tone: "error",
                                                                        text: conflictMessage(
                                                                            error,
                                                                            t,
                                                                        ),
                                                                    }),
                                                            );
                                                }}
                                            >
                                                {t("aw_vault_purge")}
                                            </Button>
                                        </Stack>
                                    ))}
                                </Stack>
                            ) : entries.length == 0 ? (
                                <VaultEmptyState
                                    onAdd={() => setForm({ mode: "add" })}
                                />
                            ) : (
                                <>
                                    <VaultFilters
                                        source={sourceFilter}
                                        onSourceChange={setSourceFilter}
                                        tags={tags}
                                        selectedTag={selectedTag}
                                        onSelectTag={setSelectedTag}
                                    />
                                    {visible.length == 0 ? (
                                        <Typography
                                            sx={{
                                                py: 6,
                                                textAlign: "center",
                                                fontSize: 13,
                                                fontWeight: 500,
                                                color: "text.muted",
                                            }}
                                        >
                                            {t("aw_vault_no_results")}
                                        </Typography>
                                    ) : (
                                        <Box
                                            sx={{
                                                display: "grid",
                                                gridTemplateColumns: {
                                                    xs: "1fr",
                                                    sm: "repeat(auto-fill, minmax(280px, 1fr))",
                                                },
                                                gap: { xs: 1.5, sm: 2 },
                                            }}
                                        >
                                            {visible.map((entry) => (
                                                <VaultCodeCard
                                                    key={entry.id}
                                                    entry={entry}
                                                    timeOffset={timeOffset}
                                                    isAdvancing={
                                                        advancingId == entry.id
                                                    }
                                                    onEdit={(value) => {
                                                        setSubmission({
                                                            status: "idle",
                                                        });
                                                        setForm({
                                                            mode: "edit",
                                                            entry: value,
                                                        });
                                                    }}
                                                    onDelete={setPendingDelete}
                                                    onTogglePin={(value) =>
                                                        void togglePin(value)
                                                    }
                                                    onAdvanceCounter={
                                                        advanceCounter
                                                    }
                                                />
                                            ))}
                                        </Box>
                                    )}
                                </>
                            )}
                        </>
                    )}
                </Stack>
            </Stack>
            <SearchDock
                value={query}
                onChange={setQuery}
                hidden={
                    view != "list" ||
                    form.mode != "closed" ||
                    entries.length == 0
                }
            />
            {pendingDelete && (
                <DeleteConfirm
                    entry={pendingDelete}
                    onCancel={() => setPendingDelete(undefined)}
                    onConfirm={() => void removeEntry(pendingDelete)}
                />
            )}
            {banner && <VaultBanner {...banner} />}
        </Stack>
    );
};

export default VaultPage;

/** `VaultBanner` sits above the list so a failed write is never silent. */
const VaultBanner: React.FC<{ tone: "ok" | "error"; text: string }> = ({
    tone,
    text,
}) => (
    <Box
        role="status"
        sx={(theme) => ({
            position: "fixed",
            left: "50%",
            bottom: { xs: 76, sm: 24 },
            transform: "translateX(-50%)",
            zIndex: 20,
            px: 2,
            py: 1,
            borderRadius: "10px",
            fontSize: 12.5,
            fontWeight: 600,
            color: tone == "ok" ? "#027a48" : "critical.main",
            backgroundColor: tone == "ok" ? "#ecfdf3" : "#fef3f2",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.14)",
            ...theme.applyStyles("dark", {
                backgroundColor: tone == "ok" ? "#0f2e21" : "#3a1414",
            }),
        })}
    >
        {text}
    </Box>
);

const conflictMessage = (e: unknown, t: typeof import("i18next").t) => {
    const status = (e as { status?: number } | undefined)?.status;
    if (status == 409) return t("aw_vault_error_conflict");
    if (status == 401 || status == 403) return t("aw_vault_error_locked");
    if (typeof status == "number" && status >= 500)
        return t("aw_vault_error_server");
    return t("aw_vault_error_network");
};

const VaultToolbar: React.FC<{
    onAdd: () => void;
    onSettings: () => void;
    onLogout: () => void;
}> = ({ onAdd, onSettings, onLogout }) => {
    const [adding, setAdding] = useState(false);
    return (
        <Stack
            component="header"
            direction="row"
            sx={{
                flexShrink: 0,
                alignItems: "center",
                gap: 1,
                px: { xs: 2, sm: 3 },
                py: { xs: 1.5, sm: 2 },
            }}
        >
            <BrandLogo size={30} />
            <Box component="h1" sx={{ display: "flex", flex: 1, m: 0 }}>
                <BrandWordmark />
            </Box>
            <FocusVisibleButton
                color="primary"
                aria-label={t("aw_vault_add_action")}
                onClick={() => {
                    setAdding(true);
                    onAdd();
                }}
                onBlur={() => setAdding(false)}
                startIcon={
                    <Box component="span" sx={{ display: "flex" }}>
                        <HugeiconsIcon
                            icon={Add01Icon}
                            size={16}
                            strokeWidth={2.4}
                        />
                    </Box>
                }
                sx={(theme) => ({
                    minWidth: 0,
                    height: 36,
                    px: { xs: 1.25, sm: 1.75 },
                    borderRadius: "10px",
                    fontSize: 13,
                    fontWeight: 700,
                    textTransform: "none",
                    color: "#fff",
                    backgroundColor: theme.vars.palette.accent.main,
                    boxShadow: adding
                        ? "0 0 0 2px rgba(150,16,214,0.3)"
                        : "none",
                    "&:hover": { filter: "brightness(1.08)" },
                    "&.Mui-focusVisible": {
                        outline: "2px solid",
                        outlineColor: "accent.main",
                        outlineOffset: 2,
                    },
                })}
            >
                {/* The visible label is shortened on mobile, so the accessible
                    name is set once here and both faces keep it. */}
                <Box
                    component="span"
                    aria-hidden
                    sx={{ display: { xs: "none", sm: "inline" } }}
                >
                    {t("aw_vault_add_action")}
                </Box>
                <Box
                    component="span"
                    aria-hidden
                    sx={{ display: { xs: "inline", sm: "none" } }}
                >
                    {t("aw_vault_add_short")}
                </Box>
            </FocusVisibleButton>
            <SettingsMenu {...{ onSettings, onLogout }} />
        </Stack>
    );
};

const VaultLoading: React.FC = () => (
    <Stack sx={{ py: 8, alignItems: "center", gap: 1 }}>
        <Typography sx={{ fontSize: 13, fontWeight: 500, color: "text.muted" }}>
            {t("aw_vault_loading")}
        </Typography>
    </Stack>
);

/** Pill-shaped switch between the vault's own sections, selected state visible. */
const SectionTab: React.FC<{
    label: string;
    selected: boolean;
    onClick: () => void;
}> = ({ label, selected, onClick }) => (
    <FocusVisibleButton
        color="secondary"
        onClick={onClick}
        aria-pressed={selected}
        sx={(theme) => ({
            minWidth: 0,
            height: 34,
            px: 1.5,
            borderRadius: "10px",
            fontSize: 13,
            fontWeight: 700,
            textTransform: "none",
            color: selected ? "accent.main" : "text.muted",
            backgroundColor: selected
                ? "rgba(150, 16, 214, 0.09)"
                : "transparent",
            "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.05)" },
            "&:active": { backgroundColor: "rgba(0, 0, 0, 0.09)" },
            "&.Mui-focusVisible": {
                outline: "2px solid",
                outlineColor: "accent.main",
                outlineOffset: 2,
            },
            ...theme.applyStyles("dark", {
                color: selected ? "#c76cff" : "text.muted",
                backgroundColor: selected
                    ? "rgba(199, 108, 255, 0.16)"
                    : "transparent",
                "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.07)" },
                "&:active": { backgroundColor: "rgba(255, 255, 255, 0.12)" },
            }),
        })}
    >
        {label}
    </FocusVisibleButton>
);

interface VaultFiltersProps {
    source: string;
    onSourceChange: (id: string) => void;
    tags: string[];
    selectedTag: string | undefined;
    onSelectTag: (tag: string | undefined) => void;
}

/**
 * Source and tag controls, in one row on desktop and stacked on mobile. The
 * source filter shows its marks; the tag row is a filter, so it uses the same
 * chips the cards do.
 */
const VaultFilters: React.FC<VaultFiltersProps> = ({
    source,
    onSourceChange,
    tags,
    selectedTag,
    onSelectTag,
}) => (
    <Stack
        direction={{ xs: "column", md: "row" }}
        sx={{ gap: 1, alignItems: { xs: "flex-start", md: "center" } }}
    >
        <SourceFilter
            value={source}
            onChange={onSourceChange}
            sources={[
                { id: "all", label: t("aw_source_all") },
                ...getProviders().map((provider) => ({
                    id: provider.id,
                    label: provider.displayName || t("aw_source_kv"),
                })),
            ]}
        />
        {tags.length > 0 && (
            <Stack
                direction="row"
                sx={{ gap: 0.5, flexWrap: "wrap", rowGap: 0.5, minWidth: 0 }}
            >
                <TagChip
                    label={t("aw_vault_tag_all")}
                    selected={!selectedTag}
                    onClick={() => onSelectTag(undefined)}
                />
                {tags.map((tag) => (
                    <TagChip
                        key={tag}
                        label={tag}
                        selected={selectedTag == tag}
                        onClick={() =>
                            onSelectTag(selectedTag == tag ? undefined : tag)
                        }
                    />
                ))}
            </Stack>
        )}
    </Stack>
);

/**
 * Search stays docked on mobile: the list is long and the field would otherwise
 * scroll away. On desktop it is inline above the grid.
 */
const SearchDock: React.FC<{
    value: string;
    onChange: (value: string) => void;
    hidden: boolean;
}> = ({ value, onChange, hidden }) => (
    <Stack
        direction="row"
        sx={(theme) => ({
            display: hidden ? "none" : "flex",
            position: "sticky",
            bottom: { xs: 12, sm: 20 },
            alignItems: "center",
            gap: 1,
            mx: "auto",
            mb: { xs: 2, sm: 3 },
            mt: 2,
            px: 1.5,
            width: { xs: "calc(100% - 32px)", sm: 420 },
            height: 44,
            borderRadius: "12px",
            backgroundColor: theme.vars.palette.background.paper,
            border: "1px solid",
            borderColor: "stroke.faint",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
            zIndex: 10,
            "&:focus-within": { borderColor: "stroke.muted" },
            ...theme.applyStyles("dark", { backgroundColor: "#212121" }),
        })}
    >
        <Box sx={{ display: "flex", color: "text.faint" }}>
            <HugeiconsIcon icon={Search01Icon} size={17} strokeWidth={1.8} />
        </Box>
        <InputBase
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={t("aw_vault_search_placeholder")}
            fullWidth
            inputProps={{ "aria-label": t("aw_vault_search_placeholder") }}
            sx={{ fontSize: 14, fontWeight: 500 }}
        />
        {value && (
            <Box
                component="button"
                type="button"
                onClick={() => onChange("")}
                aria-label={t("clear_search")}
                sx={{
                    border: "none",
                    background: "transparent",
                    font: "inherit",
                    fontSize: 12,
                    fontWeight: 600,
                    color: "text.muted",
                    cursor: "pointer",
                }}
            >
                {t("aw_vault_clear")}
            </Box>
        )}
    </Stack>
);

interface DeleteConfirmProps {
    entry: VaultEntry;
    onCancel: () => void;
    onConfirm: () => void;
}

/** Second confirmation before a delete: the row is not recoverable. */
const DeleteConfirm: React.FC<DeleteConfirmProps> = ({
    entry,
    onCancel,
    onConfirm,
}) => (
    <Box
        role="dialog"
        aria-modal="true"
        aria-label={t("aw_vault_delete_title")}
        onClick={onCancel}
        sx={(theme) => ({
            position: "fixed",
            inset: 0,
            zIndex: 30,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            p: 2,
            backgroundColor: "rgba(0, 0, 0, 0.32)",
            backdropFilter: "blur(2px)",
            ...theme.applyStyles("dark", {
                backgroundColor: "rgba(0, 0, 0, 0.5)",
            }),
        })}
    >
        <Stack
            onClick={(e) => e.stopPropagation()}
            sx={(theme) => ({
                width: "100%",
                maxWidth: 380,
                p: 2,
                gap: 1.5,
                borderRadius: "16px",
                border: "1px solid",
                borderColor: "stroke.faint",
                backgroundColor: "#fff",
                boxShadow: "0 20px 48px rgba(0, 0, 0, 0.2)",
                ...theme.applyStyles("dark", { backgroundColor: "#212121" }),
            })}
        >
            <Stack sx={{ gap: 0.5 }}>
                <Typography sx={{ fontSize: 15, fontWeight: 700 }}>
                    {t("aw_vault_delete_title")}
                </Typography>
                <Typography
                    sx={{
                        fontSize: 13,
                        fontWeight: 500,
                        lineHeight: "20px",
                        color: "text.muted",
                    }}
                >
                    {t("aw_vault_delete_body", {
                        issuer: entry.issuer,
                        account: entry.account,
                    })}
                </Typography>
            </Stack>
            <Stack direction="row" sx={{ gap: 1, justifyContent: "flex-end" }}>
                <FocusVisibleButton
                    color="secondary"
                    onClick={onCancel}
                    sx={dialogSecondarySx}
                >
                    {t("cancel")}
                </FocusVisibleButton>
                <FocusVisibleButton
                    color="secondary"
                    onClick={onConfirm}
                    sx={(theme) => ({
                        ...dialogSecondarySx(theme),
                        color: "#fff",
                        backgroundColor: theme.vars.palette.critical.main,
                        "&:hover": { filter: "brightness(1.08)" },
                    })}
                >
                    {t("aw_vault_delete_confirm")}
                </FocusVisibleButton>
            </Stack>
        </Stack>
    </Box>
);

const dialogSecondarySx = (theme: Theme) => ({
    minWidth: 0,
    height: 36,
    px: 1.75,
    borderRadius: "9px",
    fontSize: 12.5,
    fontWeight: 700,
    textTransform: "none",
    color: "text.base",
    backgroundColor: "#f4f4f4",
    "&:hover": { backgroundColor: "#ececec" },
    ...theme.applyStyles("dark", {
        backgroundColor: "#2b2b2b",
        "&:hover": { backgroundColor: "#333" },
    }),
});
