import {
    createVaultEnvelope,
    decryptEntry,
    encryptEntry,
    unwrapVaultKey,
} from "./crypto";
import type { EnteBinding } from "./ente-session-storage";
import type { EnteRestoration, createEnteSessionStore } from "./ente-sessions";
import { normalizeOtp } from "./otp";
import {
    LOCAL_SOURCE_ID,
    MAX_BATCH,
    type EnteDetachChoice,
    type EnteProvider,
    type EnteSourceMode,
    type VaultEntry,
    type VaultOtp,
    type VaultProvider,
} from "./types";
import { vaultApi } from "./vault-api";

interface UnlockedVault {
    abort: AbortController;
    enteSessions?: Promise<ReturnType<typeof createEnteSessionStore>>;
    restoration?: Promise<Record<string, EnteRestoration>>;
    providers: Map<string, VaultProvider>;
    liveEntries: Map<string, VaultEntry[]>;
    key: Uint8Array;
    vaultId: string;
    entries: Map<string, { entry: VaultEntry; revision: number }>;
}

let active: UnlockedVault | undefined;
let pendingPassword: string | undefined;
let generation = 0;
let mutating = false;

export const hasPendingPassword = () => pendingPassword !== undefined;

export const setPendingPassword = (password: string | undefined) => {
    pendingPassword = password;
};

export function lock() {
    generation++;
    pendingPassword = undefined;
    active?.abort.abort();
    active?.key.fill(0);
    active?.entries.clear();
    active = undefined;
}

// Metadata editing uses the administrator session, even while the vault is locked.
export const updateMetadata = vaultApi.updateMetadata;

export const isUnlocked = () => active !== undefined;
export const getEntries = (sourceId?: string): VaultEntry[] =>
    listEntries(false, sourceId);
export const getTrashedEntries = (sourceId?: string): VaultEntry[] =>
    listEntries(true, sourceId);
export const getProviders = (): VaultProvider[] =>
    [...(active?.providers.values() ?? [])]
        .filter(({ disconnected }) => !disconnected)
        .map((provider) => ({ ...provider }));

export const getVaultBackup = () => ({
    sources: getProviders().map(({ id, displayName }) => ({ id, displayName })),
    entries: getSyncEntries().map(({ entry }) => entry),
});

export function updateProviderSyncStatus(
    id: string,
    syncStatus: VaultProvider["syncStatus"],
    lastSyncedAt?: number,
) {
    const provider = active?.providers.get(id);
    if (provider) {
        provider.syncStatus = syncStatus;
        provider.lastSyncedAt = lastSyncedAt;
    }
}

export const saveEnteProvider = (provider: Omit<EnteProvider, "type">) =>
    change(async (vault) => {
        const saved = await vaultApi.saveProvider(provider);
        assertActive(vault);
        vault.liveEntries.delete(saved.id);
        vault.providers.set(saved.id, {
            ...vault.providers.get(saved.id),
            ...saved,
            syncStatus: vault.providers.get(saved.id)?.syncStatus ?? "idle",
        });
        return { ...vault.providers.get(saved.id)! };
    });

function listEntries(trashed: boolean, sourceId?: string) {
    if (!active) return [];
    const live = [...active.liveEntries.values()].flat();
    return [
        ...getSyncEntries().map(({ entry }) => entry),
        ...structuredClone(live),
    ]
        .filter((entry) => {
            const provider = active?.providers.get(entry.sourceId);
            return (
                entry.displayOnly ||
                provider?.mode !== "display" ||
                provider.disconnected
            );
        })
        .filter(
            (entry) =>
                (entry.trashedAt != null) === trashed &&
                (sourceId === undefined || entry.sourceId === sourceId),
        );
}

export const getSyncEntries = () =>
    [...(active?.entries.values() ?? [])].map((row) => structuredClone(row));

/** How many KV entries are kept as a backup of one Ente source. */
export const countSourceBackups = (sourceId: string) =>
    getSyncEntries().filter(
        ({ entry }) => entry.sourceId === sourceId && entry.syncWithEnte,
    ).length;

export type SourceModeSwitch = "keep" | "delete";

export interface SourceModeChange {
    sourceId: string;
    mode: EnteSourceMode;
}

/**
 * Switch a data source between "show only" and "back up to KV".
 *
 * The switch never decides on its own what happens to existing backups: the
 * caller asks first and passes the answer back. Without an explicit answer the
 * call is refused, so a switch can never quietly delete a backup.
 *
 * - `backup` starts copying this account's entries into its KV partition on the
 *   next sync. Anything already there is kept.
 * - `display` stops copying. `keep` leaves the existing backup rows in place
 *   (they stay visible and are not re-synced); `delete` removes them from the
 *   KV partition. Nothing is ever deleted from Ente itself.
 */
export const setSourceMode = (
    { sourceId, mode }: SourceModeChange,
    backupChoice?: SourceModeSwitch,
) =>
    change(async (vault) => {
        const provider = vault.providers.get(sourceId);
        if (provider?.type !== "ente") throw new Error("Unknown Ente source");
        if (provider.disconnected)
            throw new Error("Connect the data source first");
        const previous = provider.mode ?? "display";
        const backups = countSourceBackups(sourceId);
        if (previous === mode) return { ...provider };
        if (previous === "backup" && mode === "display" && backups > 0) {
            if (!backupChoice)
                throw new Error("Choose what happens to the KV backup");
            if (backupChoice === "delete")
                await removeSourceBackups(vault, sourceId);
        }
        const saved = await vaultApi.saveProvider({
            id: provider.id,
            displayName: provider.displayName,
            note: provider.note,
            icon: provider.icon,
            disconnected: false,
            mode,
        });
        assertActive(vault);
        vault.providers.set(sourceId, { ...provider, ...saved, mode });
        // A display-only source never keeps live rows around a mode switch.
        vault.liveEntries.delete(sourceId);
        return { ...vault.providers.get(sourceId)! };
    });

async function removeSourceBackups(vault: UnlockedVault, sourceId: string) {
    for (const [id, { entry, revision }] of [...vault.entries]) {
        if (entry.sourceId !== sourceId) continue;
        await vaultApi.remove(id, revision, sourceId);
        assertActive(vault);
        vault.entries.delete(id);
    }
}

async function load(
    vault: UnlockedVault,
    snapshot: Awaited<ReturnType<typeof vaultApi.get>>,
    check: () => void,
    sourceId = LOCAL_SOURCE_ID,
) {
    const entries: UnlockedVault["entries"] = new Map();
    for (
        let offset = 0;
        offset < snapshot.index.entries.length;
        offset += MAX_BATCH
    ) {
        const page = snapshot.index.entries.slice(offset, offset + MAX_BATCH);
        const ids = page.map(({ id }) => id);
        const batch = await (sourceId === LOCAL_SOURCE_ID
            ? vaultApi.batch(ids)
            : vaultApi.batch(ids, sourceId));
        check();
        const byId = new Map(batch.entries.map((entry) => [entry.id, entry]));
        for (const metadata of page) {
            const entry = byId.get(metadata.id);
            if (entry?.revision !== metadata.revision) {
                throw new Error("Vault changed while loading. Try again.");
            }
            const decrypted = await decryptEntry(
                entry,
                vault.vaultId,
                vault.key,
            );
            check();
            if (decrypted.sourceId !== sourceId)
                throw new Error("Vault source mismatch");
            entries.set(entry.id, {
                entry: decrypted,
                revision: entry.revision,
            });
        }
    }
    return entries;
}

async function loadSources(
    vault: UnlockedVault,
    snapshot: Awaited<ReturnType<typeof vaultApi.get>>,
    check: () => void,
) {
    const entries = await load(vault, snapshot, check);
    const providers = new Map<string, VaultProvider>([
        [
            LOCAL_SOURCE_ID,
            {
                id: LOCAL_SOURCE_ID,
                type: "kv",
                displayName: snapshot.displayName ?? "KV",
                note: snapshot.note,
                syncStatus: "idle",
            },
        ],
    ]);
    for (const provider of snapshot.providers ?? []) {
        const partition = await vaultApi.get(provider.id);
        check();
        if (partition.envelope.vaultId !== vault.vaultId)
            throw new Error("Vault identity changed");
        for (const [id, row] of await load(
            vault,
            partition,
            check,
            provider.id,
        )) {
            if (entries.has(id)) throw new Error("Duplicate vault entry ID");
            entries.set(id, row);
        }
        providers.set(provider.id, {
            syncStatus: "idle",
            ...vault.providers.get(provider.id),
            ...provider,
        });
    }
    check();
    vault.providers = providers;
    vault.entries = entries;
}

export async function unlock(password = pendingPassword) {
    lock();
    if (!password) throw new Error("Enter your password to unlock the vault");
    const attempt = generation;
    const snapshot = await vaultApi.get();
    const key = await unwrapVaultKey(password, snapshot.envelope);
    const vault: UnlockedVault = {
        key,
        abort: new AbortController(),
        vaultId: snapshot.envelope.vaultId,
        entries: new Map(),
        providers: new Map(),
        liveEntries: new Map(),
    };
    const check = () => {
        if (attempt !== generation)
            throw new Error("Vault unlock was cancelled");
    };
    try {
        check();
        await loadSources(vault, snapshot, check);
        check();
        active = vault;
        const ids = [...vault.providers.values()]
            .filter(
                ({ type, disconnected }) => type === "ente" && !disconnected,
            )
            .map(({ id }) => id);
        if (ids.length) {
            vault.restoration = Promise.all(
                ids.map(async (id) => {
                    try {
                        return [id, await restoreEnteSession(id)] as const;
                    } catch {
                        return [
                            id,
                            { status: "error", failure: "vault" },
                        ] as const;
                    }
                }),
            ).then(
                (rows) =>
                    Object.fromEntries(rows) as Record<string, EnteRestoration>,
            );
        }
    } catch (error) {
        key.fill(0);
        throw error;
    }
}

export async function initialize(password = pendingPassword) {
    lock();
    if (!password)
        throw new Error("Enter your password to initialize the vault");
    const attempt = generation;
    const envelope = await createVaultEnvelope(password);
    if (attempt !== generation)
        throw new Error("Vault initialization was cancelled");
    await vaultApi.init(envelope);
    if (attempt !== generation)
        throw new Error("Vault initialization was cancelled");
    await unlock(password);
}

async function change<T>(
    operation: (vault: UnlockedVault) => Promise<T>,
): Promise<T> {
    const vault = active;
    if (!vault) throw new Error("Unlock the vault first");
    if (mutating) throw new Error("A vault operation is already in progress");
    mutating = true;
    try {
        const result = await operation(vault);
        assertActive(vault);
        return result;
    } finally {
        mutating = false;
    }
}

function assertActive(vault: UnlockedVault) {
    if (active !== vault) throw new Error("Vault is locked");
}

export const refreshEntries = () =>
    change(async (vault) => {
        const snapshot = await vaultApi.get();
        if (snapshot.envelope.vaultId !== vault.vaultId) {
            lock();
            throw new Error("Vault identity changed. Unlock again.");
        }
        await loadSources(vault, snapshot, () => assertActive(vault));
    });

export const addEntry = (otp: VaultOtp, destinations: string[] = []) =>
    change(async (vault) => {
        const selected = [...new Set(destinations)];
        for (const sourceId of selected) assertTarget(vault, sourceId);
        const now = Date.now();
        const entry: VaultEntry = {
            ...normalizeOtp(structuredClone(otp)),
            id: crypto.randomUUID(),
            sourceId: LOCAL_SOURCE_ID,
            syncWithEnte: false,
            syncState: "local-only",
            origin: "kv",
            createdAt: now,
            updatedAt: now,
            ...(selected.length > 0 && { syncDestinationIds: selected }),
        };
        const box = await encryptEntry(entry, vault.vaultId, 1, vault.key);
        assertActive(vault);
        const {
            entry: { revision },
        } = await vaultApi.create(entry.id, box);
        assertActive(vault);
        vault.entries.set(entry.id, { entry, revision });
        // Copies are created from the saved row, so their parent exists first
        // and a failure leaves the original intact.
        if (selected.length > 0) await reconcileCopies(vault, entry);
        return structuredClone(entry);
    });

async function saveEntry(
    vault: UnlockedVault,
    entry: VaultEntry,
    expectedRevision: number,
) {
    const box = await encryptEntry(
        entry,
        vault.vaultId,
        expectedRevision + 1,
        vault.key,
    );
    assertActive(vault);
    const result = expectedRevision
        ? await vaultApi.update(entry.id, box, expectedRevision, entry.sourceId)
        : await vaultApi.create(entry.id, box, entry.sourceId);
    assertActive(vault);
    vault.entries.set(entry.id, { entry, revision: result.entry.revision });
    return structuredClone(entry);
}

export const saveSyncEntry = (entry: VaultEntry, expectedRevision: number) =>
    change(async (vault) => {
        if ((vault.entries.get(entry.id)?.revision ?? 0) !== expectedRevision)
            throw new Error("Vault entry changed during sync");
        const saved = await saveEntry(
            vault,
            structuredClone(entry),
            expectedRevision,
        );
        if (!entry.syncSourceEntry && entry.syncDestinationIds?.length)
            await reconcileCopies(vault, entry);
        return saved;
    });

function editEntry(id: string, edit: (entry: VaultEntry) => VaultEntry) {
    return change(async (vault) => {
        const current = vault.entries.get(id);
        if (!current) throw new Error("Vault entry not found");
        const entry = edit(structuredClone(current.entry));
        const saved = await saveEntry(vault, entry, current.revision);
        if (
            !entry.syncSourceEntry &&
            (entry.syncDestinationIds || current.entry.syncDestinationIds)
        )
            await reconcileCopies(vault, entry);
        return saved;
    });
}

async function reconcileCopies(vault: UnlockedVault, entry: VaultEntry) {
    const destinations = new Set(entry.syncDestinationIds ?? []);
    const copies = [...vault.entries.values()].filter(
        ({ entry: copy }) => copy.syncSourceEntry === entry.id,
    );
    for (const { entry: copy, revision } of copies) {
        const target = vault.providers.get(copy.sourceId);
        if (!target || target.disconnected || target.mode === "display")
            continue;
        const selected = destinations.delete(copy.sourceId);
        if (!selected && copy.trashedAt != null) continue;
        const { otp } = copyFields(entry);
        const next: VaultEntry = {
            ...copy,
            ...otp,
            counter: otp.counter,
            updatedAt: nextTime(copy),
            trashedAt: selected ? entry.trashedAt : Date.now(),
            syncState:
                copy.sourceId === LOCAL_SOURCE_ID ? "local-only" : "pending",
        };
        await saveEntry(vault, next, revision);
    }
    for (const sourceId of destinations) {
        const target = vault.providers.get(sourceId);
        if (!target || target.disconnected || target.mode === "display")
            continue;
        const { otp } = copyFields(entry);
        const remote = sourceId !== LOCAL_SOURCE_ID;
        const now = Date.now();
        await saveEntry(
            vault,
            {
                ...otp,
                id: crypto.randomUUID(),
                sourceId,
                origin: remote ? "ente" : "kv",
                syncSourceEntry: entry.id,
                syncTargetSourceId: remote ? sourceId : undefined,
                syncWithEnte: remote,
                syncState: remote ? "pending" : "local-only",
                trashedAt: entry.trashedAt,
                createdAt: now,
                updatedAt: now,
            },
            0,
        );
    }
}

function copyFields(entry: VaultEntry) {
    const {
        issuer,
        account,
        secret,
        type,
        algorithm,
        period,
        digits,
        counter,
        tags,
        note,
        pinned,
        extra,
    } = entry;
    return {
        otp: {
            issuer,
            account,
            secret,
            type,
            algorithm,
            period,
            digits,
            counter,
            tags,
            note,
            pinned,
            extra,
        },
    };
}

export const setEntryDestinations = (id: string, destinations: string[]) =>
    editEntry(id, (entry) => applyDestinations(entry, destinations));

function applyDestinations(entry: VaultEntry, destinations: string[]) {
    if (entry.displayOnly || entry.syncSourceEntry || entry.syncCopyOf)
        throw new Error("This entry cannot be synced");
    const selected = [...new Set(destinations)];
    for (const sourceId of selected) {
        const target = active?.providers.get(sourceId);
        if (
            sourceId === entry.sourceId ||
            !target ||
            target.disconnected ||
            target.mode === "display"
        )
            throw new Error("Invalid sync destination");
    }
    // Keep imported entries associated with their own account.
    if (entry.sourceId === LOCAL_SOURCE_ID && entry.syncTargetSourceId) {
        entry.syncWithEnte = false;
        entry.enteDetach = "keep";
    }
    entry.syncDestinationIds = selected;
    return entry;
}

const nextTime = (entry: VaultEntry) =>
    Math.max(Date.now(), entry.updatedAt + 1);

export const updateEntry = (
    id: string,
    otp: VaultOtp,
    destinations?: string[],
) =>
    editEntry(id, (current) => {
        const entry = {
            ...current,
            ...normalizeOtp(structuredClone(otp)),
            updatedAt: nextTime(current),
            syncState: current.syncWithEnte
                ? ("pending" as const)
                : current.syncState,
        };
        if (entry.type !== "hotp") delete entry.counter;
        if (destinations) applyDestinations(entry, destinations);
        return entry;
    });

function setTrashed(id: string, trashed: boolean) {
    return editEntry(id, (entry) => {
        if (!trashed && entry.enteTombstone)
            throw new Error(
                "A permanently deleted Ente entry cannot be restored in place",
            );
        if ((entry.trashedAt != null) !== trashed) {
            entry.updatedAt = nextTime(entry);
            entry.trashedAt = trashed ? entry.updatedAt : null;
            if (entry.syncWithEnte) entry.syncState = "pending";
        }
        return entry;
    });
}

export const trashEntry = (id: string) => setTrashed(id, true);
export const restoreEntry = (id: string) => setTrashed(id, false);
export const deleteEntry = trashEntry;

export const setSyncWithEnte = (
    id: string,
    enabled: boolean,
    choice?: EnteDetachChoice,
) =>
    editEntry(id, (entry) => {
        if (enabled === entry.syncWithEnte && choice === undefined)
            return entry;
        if (choice && (enabled || !entry.enteEntityId))
            throw new Error("Detach choice requires a disabled Ente mapping");
        if (enabled && entry.enteDetach) entry.syncBase = undefined;
        entry.syncWithEnte = enabled;
        entry.enteDetach = enabled ? undefined : choice;
        entry.syncState =
            enabled || (entry.enteEntityId && choice !== "keep")
                ? "pending"
                : "local-only";
        return entry;
    });

function assertTarget(vault: UnlockedVault | undefined, sourceId?: string) {
    if (
        sourceId !== undefined &&
        vault?.providers.get(sourceId)?.type !== "ente"
    )
        throw new Error("Unknown Ente source");
}

export const setSyncTargetSourceId = (id: string, sourceId?: string) =>
    editEntry(id, (entry) => {
        assertTarget(active, sourceId);
        if (entry.syncTargetSourceId === sourceId) return entry;
        const oldSourceId = entry.syncTargetSourceId;
        const links = entry.retiredEnteLinks ?? [];
        if (entry.enteEntityId && oldSourceId && !entry.enteTombstone) {
            links.push({
                sourceId: oldSourceId,
                entityId: entry.enteEntityId,
                version: entry.syncBase?.enteVersion,
                choice: entry.enteDetach,
            });
        }
        const previous = links.find((link) => link.sourceId === sourceId);
        entry.retiredEnteLinks = links.filter((link) => link !== previous);
        entry.syncTargetSourceId = sourceId;
        entry.enteEntityId = previous?.entityId;
        entry.syncBase = undefined;
        entry.lastSyncedAt = undefined;
        entry.enteTombstone = undefined;
        entry.enteDetach = undefined;
        entry.syncState = entry.syncWithEnte ? "pending" : "local-only";
        return entry;
    });

export const confirmEnteTargetChange = (
    id: string,
    sourceId: string,
    choice: EnteDetachChoice,
) =>
    editEntry(id, (entry) => {
        const link = entry.retiredEnteLinks?.find(
            (link) => link.sourceId === sourceId,
        );
        if (!link) throw new Error("Old Ente mapping not found");
        link.choice = choice;
        return entry;
    });

export const purgeEntry = (id: string) =>
    change(async (vault) => {
        const current = vault.entries.get(id);
        if (!current) throw new Error("Vault entry not found");
        if (current.entry.trashedAt == null)
            throw new Error("Trash the entry first");
        if (
            current.entry.retiredEnteLinks?.length ||
            (current.entry.enteEntityId && !current.entry.enteTombstone)
        )
            throw new Error(
                "Ente still has this entry and would import it again",
            );
        await vaultApi.remove(id, current.revision, current.entry.sourceId);
        assertActive(vault);
        vault.entries.delete(id);
    });

export function bindSyncSession() {
    const vault = active;
    if (!vault) throw new Error("Unlock the vault first");
    return () => assertActive(vault);
}

async function enteSessions() {
    const vault = active;
    if (!vault) throw new Error("Unlock the vault first");
    return (vault.enteSessions ??= import("./ente-sessions").then(
        ({ createEnteSessionStore }) =>
            createEnteSessionStore(
                vault.vaultId,
                vault.key,
                (id) => {
                    assertActive(vault);
                    if (
                        vault.providers.get(id)?.type !== "ente" ||
                        vault.providers.get(id)?.disconnected
                    )
                        throw new Error("Unknown Ente source");
                },
                vault.abort.signal,
            ),
    ));
}

export const waitForEnteRestoration = () =>
    active?.restoration ?? Promise.resolve({});
export const restoreEnteSession = async (id: string) =>
    (await enteSessions()).restore(id);
export const getEnteRestoration = async (id: string) =>
    (await enteSessions()).state(id);
export const getRestoredEnteSync = async (id: string) =>
    (await enteSessions()).engine(id);
export const saveEnteSession = async (id: string, binding: EnteBinding) =>
    (await enteSessions()).save(id, binding);
export const setEnteSessionSyncEnabled = async (id: string, enabled: boolean) =>
    (await enteSessions()).setEnabled(id, enabled);
export const removeEnteSession = async (id: string) =>
    (await enteSessions()).remove(id);

export function replaceLiveEntries(sourceId: string, entries: VaultEntry[]) {
    active?.liveEntries.set(sourceId, entries);
}
