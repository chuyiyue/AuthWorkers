import type { EnteBinding } from "./ente-session-storage";
import type { EnteRestoration, createEnteSessionStore } from "./ente-sessions";
import {
    createVaultEnvelope,
    decryptEntry,
    encryptEntry,
    unwrapVaultKey,
} from "./crypto";
import { normalizeOtp } from "./otp";
import {
    LOCAL_SOURCE_ID,
    MAX_BATCH,
    type EnteDetachChoice,
    type EnteProvider,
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
    [...(active?.providers.values() ?? [])].map((provider) => ({
        ...provider,
    }));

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
        vault.providers.set(saved.id, {
            ...vault.providers.get(saved.id),
            ...saved,
            syncStatus: vault.providers.get(saved.id)?.syncStatus ?? "idle",
        });
        return { ...vault.providers.get(saved.id)! };
    });

function listEntries(trashed: boolean, sourceId?: string) {
    return getSyncEntries()
        .filter(
            ({ entry }) =>
                (entry.trashedAt != null) === trashed &&
                (sourceId === undefined || entry.sourceId === sourceId),
        )
        .map(({ entry }) => entry);
}

export const getSyncEntries = () =>
    [...(active?.entries.values() ?? [])].map((row) => structuredClone(row));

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
            .filter(({ type }) => type === "ente")
            .map(({ id }) => id);
        if (ids.length) {
            vault.restoration = Promise.all(
                ids.map(async (id) => {
                    try {
                        return [id, await restoreEnteSession(id)] as const;
                    } catch {
                        return [
                            id,
                            {
                                status: "error",
                                message: "无法恢复 Ente 会话，请重试。",
                            },
                        ] as const;
                    }
                }),
            ).then((rows) => Object.fromEntries(rows));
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

export const addEntry = (
    otp: VaultOtp,
    syncWithEnte = true,
    syncTargetSourceId?: string,
) =>
    change(async (vault) => {
        assertTarget(vault, syncTargetSourceId);
        const now = Date.now();
        const entry: VaultEntry = {
            ...normalizeOtp(structuredClone(otp)),
            id: crypto.randomUUID(),
            sourceId: LOCAL_SOURCE_ID,
            syncTargetSourceId,
            syncWithEnte,
            syncState: syncWithEnte ? "pending" : "local-only",
            origin: "kv",
            createdAt: now,
            updatedAt: now,
        };
        const box = await encryptEntry(entry, vault.vaultId, 1, vault.key);
        assertActive(vault);
        const {
            entry: { revision },
        } = await vaultApi.create(entry.id, box);
        assertActive(vault);
        vault.entries.set(entry.id, { entry, revision });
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
        return saveEntry(vault, structuredClone(entry), expectedRevision);
    });

function editEntry(id: string, edit: (entry: VaultEntry) => VaultEntry) {
    return change(async (vault) => {
        const current = vault.entries.get(id);
        if (!current) throw new Error("Vault entry not found");
        const entry = edit(structuredClone(current.entry));
        return saveEntry(vault, entry, current.revision);
    });
}

const nextTime = (entry: VaultEntry) =>
    Math.max(Date.now(), entry.updatedAt + 1);

export const updateEntry = (id: string, otp: VaultOtp) =>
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
                    if (vault.providers.get(id)?.type !== "ente")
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
