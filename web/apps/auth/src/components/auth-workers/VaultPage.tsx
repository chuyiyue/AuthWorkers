import {
    allTags,
    entryMatchesQuery,
    sortVaultEntries,
} from "@/services/auth-workers/vault/otpauth";
import type { VaultEntry } from "@/services/auth-workers/vault/types";
import {
    defaultCardLayout,
    type CardLayout,
} from "@/services/auth-workers/vault/ui-settings";
import {
    advanceHotpCounter,
    deleteVaultEntry,
    ensureVaultReady,
    getUiSettings,
    getVaultStatusIfAvailable,
    isUnlocked,
    saveUiSettings,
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
    purgeEntry,
    restoreEntry,
    setSyncTargets,
    waitForEnteRestoration,
} from "@/services/auth-workers/vault/vault-session";
import {
    Add01Icon,
    Delete02Icon,
    LayoutListIcon,
    LayoutTable01Icon,
    Search01Icon,
    ShieldKeyIcon,
    SquareArrowExpand01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Box, InputBase, Stack, Typography } from "@mui/material";
import log from "ente-base/log";
import { t } from "i18next";
import { useRouter } from "next/router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { TagChip } from "./DataSourceIdentity";
import { groupEntriesForDisplay } from "./entry-grouping";
import { IssuerIcon } from "./IssuerIcon";
import { sourceIconSrc } from "./source-icons";
import { SourceFilter } from "./SourceFilter";
import {
    codeLayouts,
    fontSize,
    pageMaxWidth,
    surfaceDark,
    surfaceLight,
} from "./design";
import {
    AppButton,
    Card,
    EmptyState,
    ListRow,
    MotionKeyframes,
    Notice,
    PageShell,
    SegmentedControl,
} from "./ui";
import { VaultCodeCard } from "./VaultCodeCard";
import { VaultEmptyState } from "./VaultEmptyState";
import { VaultEntryForm, type VaultFormSubmission } from "./VaultEntryForm";
import {
    VaultMigration,
    VaultPrepareFailed,
    VaultUnreadable,
} from "./VaultUnlock";

/**
 * What the screen is showing.
 *
 * `migration` and `unreadable` are the only two states that exist because of
 * something outside this tab: a vault created before the vault password was
 * removed, and a key record this deployment's secret no longer opens. `failed`
 * is the automatic first-run initialization not finishing; it offers a retry,
 * never a creation form. There is no `locked`: the sign-in is the lock.
 */
type View = "loading" | "migration" | "unreadable" | "failed" | "list";

const VaultPage: React.FC = () => {
    const router = useRouter();
    const [view, setView] = useState<View>("loading");
    const [, setStatus] = useState<VaultStatus | undefined>();
    const [entries, setEntries] = useState<VaultEntry[]>([]);
    const [loadError, setLoadError] = useState(false);
    // Which of the vault's two sections is showing. It used to be a menu in the
    // header; those entries are rows in settings now, and they arrive here as
    // `?panel=`. The third one, `sync`, moved to the data sources screen when
    // Roye merged the two pages, so a link that still says `panel=sync` lands on
    // the history section of that page instead of a panel that no longer exists.
    const [section, setSection] = useState<"codes" | "trash">("codes");
    useEffect(() => {
        if (!router.isReady) return;
        const panel = String(router.query.panel ?? "");
        if (panel === "sync") {
            void router.replace("/data-sources#sync-history");
            return;
        }
        if (panel === "trash") setSection("trash");
        else if (router.query.panel !== undefined) setSection("codes");
    }, [router.isReady, router.query.panel, router]);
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
    // How this account wants its codes drawn. The choice lives in the vault's
    // settings, so it arrives with the unlock and follows the reader to another
    // browser; nothing about it is kept on this device.
    const [cardLayout, setCardLayout] = useState<CardLayout>(
        () => getUiSettings().cardLayout ?? defaultCardLayout,
    );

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

    // First paint: one call decides. The session is already proved by the time
    // this screen renders, so the only questions are whether a vault exists and
    // whether it still needs its old password once.
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        const run = async () => {
            try {
                // One call: opens the existing vault, initializes the only vault
                // of a fresh deployment, or reports what the vault screen has to
                // ask for. There is no setup step between sign-in and codes.
                const prepared = await ensureVaultReady();
                if (cancelled) return;
                setStatus(
                    await getVaultStatusIfAvailable().catch(() => undefined),
                );
                if (prepared.status === "migration") {
                    setView("migration");
                    return;
                }
                if (prepared.status === "unreadable") {
                    setView("unreadable");
                    return;
                }
                if (
                    prepared.status === "failed" ||
                    prepared.status === "damaged"
                ) {
                    setView("failed");
                    return;
                }
                setView("list");
                void loadEntries();
            } catch (e) {
                log.error("Failed to read vault status", e);
                if (!cancelled) setView("failed");
            }
        };
        void run();
        return () => {
            cancelled = true;
        };
    }, [loadEntries, attempt]);

    const submitEntry = useCallback(
        async (input: VaultEntryInput, targets: string[]) => {
            if (!isUnlocked()) {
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
                    const previousTargets =
                        saved.syncTargetSourceIds ??
                        (saved.syncTargetSourceId
                            ? [saved.syncTargetSourceId]
                            : []);
                    const removed = previousTargets.filter(
                        (id) => !targets.includes(id),
                    );
                    // Dropping a target that still holds a remote copy needs a
                    // decision about that copy; ask once, for the source that
                    // actually matters (the one this entry is mapped to).
                    const needsChoice =
                        saved.enteEntityId !== undefined &&
                        removed.includes(saved.syncTargetSourceId ?? "");
                    const choice =
                        needsChoice && window.confirm(t("aw_vault_sync_detach"))
                            ? "trash"
                            : "keep";
                    saved = await setSyncTargets(saved.id, targets);
                    if (
                        removed.length &&
                        saved.retiredEnteLinks?.some((link) =>
                            removed.includes(link.sourceId),
                        )
                    ) {
                        for (const sourceId of removed) {
                            saved = await confirmEnteTargetChange(
                                saved.id,
                                sourceId,
                                choice,
                            );
                        }
                    }
                    setEntries((current) =>
                        current.map((entry) =>
                            entry.id == saved.id ? saved : entry,
                        ),
                    );
                    setBanner({ tone: "ok", text: t("aw_vault_edit_success") });
                } else {
                    const saved = await addEntry(input, targets);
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

    /**
     * Switch the list's layout. The swap happens at once — the selected segment
     * is the feedback — and the choice is written to the vault behind it. A
     * failed write puts the previous layout back and says so in the banner: a
     * switch that quietly did not stick would come back wrong next visit.
     */
    const chooseLayout = useCallback(
        (next: CardLayout) => {
            const previous = cardLayout;
            if (next == previous) return;
            setCardLayout(next);
            void saveUiSettings({ cardLayout: next }).catch((e) => {
                log.error("Failed to save the card layout", e);
                setCardLayout(previous);
                setBanner({
                    tone: "error",
                    text: t("aw_vault_layout_unstored"),
                });
            });
        },
        [cardLayout],
    );

    useEffect(() => {
        if (!banner) return;
        const timeout = setTimeout(() => setBanner(undefined), 3000);
        return () => clearTimeout(timeout);
    }, [banner]);

    const tags = useMemo(() => allTags(entries), [entries]);
    // Which sources are visible at all: every source in the vault, plus this
    // deployment's own vault. A source switched to display-only still lists its
    // codes here — the mode governs whether they are copied into the vault, not
    // whether they are shown.
    const providers = useMemo(() => getProviders(), [entries, sourceFilter]);
    const sourceOptions = useMemo(
        () => [
            { id: "all", label: t("aw_source_all") },
            ...providers.map((provider) => ({
                id: provider.id,
                label:
                    provider.displayName ||
                    (provider.id === "kv"
                        ? t("aw_source_kv")
                        : t("aw_source_ente")),
                markSrc: sourceIconSrc(
                    getUiSettings().sourceIcons?.[provider.id],
                ),
            })),
        ],
        [providers],
    );
    const filtered = useMemo(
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
    // One card per code, even when two sources hold it. Picking a single source
    // shows that source's own rows, unmerged, which is what the filter means.
    const visible = useMemo(
        () =>
            sourceFilter === "all"
                ? groupEntriesForDisplay(filtered)
                : filtered.map((entry) => ({
                      key: entry.id,
                      entries: [entry],
                      sourceIds: [entry.sourceId],
                      primary: entry,
                  })),
        [filtered, sourceFilter],
    );

    const timeOffset = 0;
    const trashed = getTrashedEntries();
    const sectionTitle =
        section == "trash"
            ? t("aw_vault_trash")
            : section == "codes"
              ? undefined
              : t("aw_vault_codes_tab");

    // How wide the page may be. Only the code list spreads: the trash, the
    // form, the empty state, the loading and failed screens are a column of
    // text and keep the shared 760 px, so a layout switch cannot leave a wide
    // header over a narrow body.
    const listShowing =
        view == "list" &&
        form.mode == "closed" &&
        section == "codes" &&
        !loadError &&
        entries.length > 0 &&
        visible.length > 0;
    const pageWidth = listShowing
        ? codeLayouts[cardLayout].pageWidth
        : pageMaxWidth;

    const addAction = (
        <AppButton
            label={t("aw_vault_add_short")}
            tone="primary"
            startIcon={Add01Icon}
            onClick={() => {
                setSection("codes");
                setForm({ mode: "add" });
            }}
        />
    );

    return (
        <PageShell
            title={sectionTitle ?? t("aw_vault_codes_tab")}
            subtitle={
                section == "codes"
                    ? entries.length
                        ? t("aw_vault_codes_count", { count: entries.length })
                        : t("aw_vault_codes_subtitle_empty")
                    : section == "trash"
                      ? t("aw_settings_trash_body")
                      : undefined
            }
            backTo={section == "codes" ? undefined : "/vault"}
            actions={
                form.mode == "closed" && section == "codes"
                    ? addAction
                    : undefined
            }
            width={pageWidth}
        >
            <MotionKeyframes />
            {loadError && <Notice>{t("aw_vault_load_error")}</Notice>}
            {view == "loading" ? (
                <EmptyState
                    busy
                    icon={ShieldKeyIcon}
                    title={t("aw_vault_loading")}
                />
            ) : view == "failed" ? (
                <VaultPrepareFailed
                    onRetry={() => {
                        setView("loading");
                        setAttempt((value) => value + 1);
                    }}
                />
            ) : view == "migration" ? (
                <VaultMigration
                    onMigrated={() => {
                        setView("list");
                        void loadEntries();
                    }}
                />
            ) : view == "unreadable" ? (
                <VaultUnreadable />
            ) : form.mode != "closed" ? (
                <VaultEntryForm
                    mode={form.mode}
                    {...(form.mode == "edit" ? { entry: form.entry } : {})}
                    entries={entries}
                    submission={submission}
                    onSubmit={(input, targets) => void submitEntry(input, targets)}
                    onCancel={() => {
                        setForm({ mode: "closed" });
                        setSubmission({ status: "idle" });
                    }}
                />
            ) : section == "trash" ? (
                <TrashList
                    entries={trashed}
                    onChange={loadEntries}
                    onError={(error) =>
                        setBanner({
                            tone: "error",
                            text: conflictMessage(error, t),
                        })
                    }
                />
            ) : entries.length == 0 ? (
                <VaultEmptyState onAdd={() => setForm({ mode: "add" })} />
            ) : (
                <>
                    <VaultToolbar
                        sources={sourceOptions}
                        source={sourceFilter}
                        onSourceChange={setSourceFilter}
                        tags={tags}
                        selectedTag={selectedTag}
                        onSelectTag={setSelectedTag}
                        layout={cardLayout}
                        onLayoutChange={chooseLayout}
                    />
                    {visible.length == 0 ? (
                        <EmptyState
                            icon={Search01Icon}
                            title={t("aw_vault_no_results")}
                        />
                    ) : (
                        <Box
                            sx={{
                                display: "grid",
                                // One template per layout, read from `codeLayouts`.
                                // It has to be a single string: Emotion only
                                // compiles a per-breakpoint object written
                                // literally here, so a shared one is ignored.
                                gridTemplateColumns: {
                                    xs: "1fr",
                                    sm: codeLayouts[cardLayout].columns,
                                },
                                gap: {
                                    xs: 1,
                                    sm: codeLayouts[cardLayout].gap,
                                },
                            }}
                        >
                            {visible.map((group) => (
                                <VaultCodeCard
                                    key={group.key}
                                    layout={cardLayout}
                                    entry={group.primary}
                                    sourceIds={group.sourceIds}
                                    sharedCount={group.entries.length}
                                    timeOffset={timeOffset}
                                    isAdvancing={
                                        advancingId == group.primary.id
                                    }
                                    onEdit={(value) => {
                                        setSubmission({ status: "idle" });
                                        setForm({ mode: "edit", entry: value });
                                    }}
                                    onDelete={setPendingDelete}
                                    onTogglePin={(value) => void togglePin(value)}
                                    onAdvanceCounter={advanceCounter}
                                />
                            ))}
                        </Box>
                    )}
                </>
            )}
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
        </PageShell>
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

interface VaultFiltersProps {
    sources: { id: string; label: string }[];
    source: string;
    onSourceChange: (id: string) => void;
    tags: string[];
    selectedTag: string | undefined;
    onSelectTag: (tag: string | undefined) => void;
    layout: CardLayout;
    onLayoutChange: (layout: CardLayout) => void;
}

/**
 * The three layouts in the order the switcher draws them. The labels are the
 * segments' tooltips; the group itself is named `aw_vault_layout_label`.
 */
const layoutOptions = [
    { value: "grid", label: "aw_vault_layout_grid", icon: LayoutTable01Icon },
    {
        value: "large",
        label: "aw_vault_layout_large",
        icon: SquareArrowExpand01Icon,
    },
    { value: "list", label: "aw_vault_layout_list", icon: LayoutListIcon },
] as const;

/**
 * The list's own controls: the source filter, the tag filter and the layout
 * switcher. On a desktop they share one line with the switcher on the right; on
 * a phone the filters keep their lines and the switcher sits under them, so
 * neither the source menu nor the tags is squeezed out at 390 px.
 */
const VaultToolbar: React.FC<VaultFiltersProps> = ({
    sources,
    source,
    onSourceChange,
    tags,
    selectedTag,
    onSelectTag,
    layout,
    onLayoutChange,
}) => (
    <Stack
        direction={{ xs: "column", md: "row" }}
        sx={{
            gap: 1,
            flexWrap: "wrap",
            alignItems: { xs: "stretch", md: "center" },
        }}
    >
        <SourceFilter
            value={source}
            onChange={onSourceChange}
            sources={sources}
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
        <SegmentedControl
            label={t("aw_vault_layout_label")}
            iconsOnly
            value={layout}
            options={layoutOptions.map((option) => ({
                value: option.value,
                label: t(option.label),
                icon: option.icon,
            }))}
            onChange={onLayoutChange}
            sx={{
                alignSelf: { xs: "flex-start", md: "auto" },
                ml: { md: "auto" },
            }}
        />
    </Stack>
);

/** Trash: the entries the user deleted, with restore and purge next to each. */
const TrashList: React.FC<{
    entries: VaultEntry[];
    onChange: () => Promise<void> | void;
    onError: (error: unknown) => void;
}> = ({ entries, onChange, onError }) => {
    if (!entries.length)
        return (
            <Card variant="plain">
                <EmptyState
                    icon={Delete02Icon}
                    title={t("aw_vault_trash_empty")}
                    body={t("aw_settings_trash_body")}
                />
            </Card>
        );
    return (
        <Card variant="plain">
            {entries.map((entry, index) => (
                <ListRow
                    key={entry.id}
                    last={index == entries.length - 1}
                    leading={<IssuerIcon issuer={entry.issuer} size={30} />}
                    title={entry.issuer}
                    description={entry.account}
                    actions={
                        <>
                            <AppButton
                                label={t("aw_vault_restore")}
                                size="row"
                                onClick={() =>
                                    void Promise.resolve(
                                        restoreEntry(entry.id),
                                    )
                                        .then(onChange)
                                        .catch(onError)
                                }
                            />
                            <AppButton
                                label={t("aw_vault_purge")}
                                size="row"
                                tone="danger"
                                onClick={() => {
                                    if (
                                        !window.confirm(
                                            t("aw_vault_purge_confirm"),
                                        )
                                    )
                                        return;
                                    void purgeEntry(entry.id)
                                        .then(onChange)
                                        .catch(onError);
                                }}
                            />
                        </>
                    }
                />
            ))}
        </Card>
    );
};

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
                backgroundColor: surfaceLight,
                boxShadow: "0 20px 48px rgba(0, 0, 0, 0.2)",
                ...theme.applyStyles("dark", { backgroundColor: surfaceDark }),
            })}
        >
            <Stack sx={{ gap: 0.5 }}>
                <Typography sx={{ fontSize: 15, fontWeight: 700 }}>
                    {t("aw_vault_delete_title")}
                </Typography>
                <Typography
                    sx={{
                        fontSize: fontSize.body,
                        fontWeight: 500,
                        lineHeight: "19px",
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
                <AppButton label={t("cancel")} onClick={onCancel} />
                <AppButton
                    label={t("aw_vault_delete_confirm")}
                    onClick={onConfirm}
                    tone="primary"
                    sx={{ backgroundColor: "#d92d20" }}
                />
            </Stack>
        </Stack>
    </Box>
);
