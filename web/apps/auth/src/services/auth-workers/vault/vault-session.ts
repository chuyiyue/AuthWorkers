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
    type SourceMode,
    sourceModeOf,
} from "./types";
import { vaultApi, VaultApiError } from "./vault-api";
import {
    encryptSettings,
    normalizeSettings,
    readSettings,
    type UiSettings,
} from "./ui-settings";

interface UnlockedVault {
    abort: AbortController;
    enteSessions?: Promise<ReturnType<typeof createEnteSessionStore>>;
    restoration?: Promise<Record<string, EnteRestoration>>;
    providers: Map<string, VaultProvider>;
    key: Uint8Array;
    vaultId: string;
    entries: Map<string, { entry: VaultEntry; revision: number }>;
    /** UI preferences as stored server-side, and their plaintext cache. */
    settings: { revision: number; value: UiSettings };
    settingsWrites: Promise<unknown>;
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

/**
 * UI preferences: read from the vault, written back to it.
 *
 * `getSettings` is synchronous and only sees what the unlock already decrypted,
 * because every screen reads it during render. A screen that wants to be sure it
 * has the latest copy calls `refreshSettings()` (or unlocks, which reads them).
 * Writes are queued behind each other; if another device wrote in the meantime
 * the revision check fails and the write is retried once on top of the fresh
 * value, so the last edit wins without a lost update.
 */
export const getSettings = (): UiSettings => active?.settings.value ?? {};

export function refreshSettings() {
    return change(async (vault) => {
        const { settings, revision } = await readSettings(
            vaultApi.getSettings,
            vault.vaultId,
            vault.key,
        );
        assertActive(vault);
        vault.settings = { revision, value: settings };
        return { ...settings };
    });
}

export function saveSettings(patch: Partial<UiSettings>) {
    const vault = active;
    if (!vault) return Promise.reject(new Error("Unlock the vault first"));
    const run = async () => {
        let lastError: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
            const { settings, revision } = await readSettings(
                vaultApi.getSettings,
                vault.vaultId,
                vault.key,
            );
            assertActive(vault);
            const next = normalizeSettings({
                ...settings,
                ...patch,
                updatedAt: Date.now(),
            });
            const box = await encryptSettings(next, vault.vaultId, vault.key);
            assertActive(vault);
            try {
                const { revision: saved } = await vaultApi.putSettings(
                    box,
                    revision,
                );
                assertActive(vault);
                vault.settings = { revision: saved, value: next };
                return { ...next };
            } catch (error) {
                lastError = error;
                if (
                    !(error instanceof VaultApiError) ||
                    error.code !== "SETTINGS_CONFLICT"
                )
                    throw error;
            }
        }
        throw lastError;
    };
    // Chain, so two quick changes cannot both read the same revision.
    const queued = vault.settingsWrites.then(run, run);
    vault.settingsWrites = queued.catch(() => undefined);
    return queued;
}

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

/**
 * Switch a source between showing its codes and mirroring them into the vault.
 *
 * The mode is part of the source record (encrypted with the vault, like the
 * name), so the change travels with the data and not with this browser. Nothing
 * is deleted when a source stops mirroring: the copies it already produced stay
 * in the vault until the user deletes them, because a mode switch is a policy
 * change, not a delete.
 */
export const setProviderMode = (id: string, mode: SourceMode) => {
    if (id === LOCAL_SOURCE_ID) throw new Error("The vault has no mode");
    return change(async (vault) => {
        const provider = vault.providers.get(id);
        if (!provider || provider.type !== "ente")
            throw new Error("Unknown Ente source");
        const saved = await vaultApi.saveProvider({
            id,
            displayName: provider.displayName,
            note: provider.note,
            icon: provider.icon,
            mode,
        });
        assertActive(vault);
        vault.providers.set(id, { ...provider, ...saved, mode });
        return { ...vault.providers.get(id)! };
    });
};

/**
 * Copy a source's codes into this deployment's vault.
 *
 * This is the "sync to vault" half of a source's mirror mode, and it runs on
 * this side only: the source is read (or, for an Ente source, has already been
 * read by the sync engine), the vault is written. Ente is never written to, so
 * the capability flags stay off and the mirror cannot loop back.
 *
 * Matching is by source id plus the OTP content, not by Ente entity id, so a
 * code that was pulled under one binding and re-read under another is still
 * recognised. An identical copy is left alone; a changed copy is overwritten;
 * a copy whose original disappeared from the source is moved to the trash.
 *
 * Returns the counts so the data source screen can say what happened.
 */
export const mirrorSourceIntoVault = (sourceId: string) =>
    change(async (vault) => {
        const provider = vault.providers.get(sourceId);
        if (!provider || provider.type !== "ente")
            throw new Error("Unknown Ente source");
        if (sourceModeOf(provider) !== "mirror")
            throw new Error("This source is display-only");

        const rows = [...vault.entries.values()];
        const originals = rows
            .map(({ entry }) => entry)
            .filter(
                (entry) =>
                    entry.sourceId === sourceId && entry.trashedAt == null,
            );
        const copies = new Map(
            rows
                .map(({ entry }) => entry)
                .filter((entry) => entry.mirroredFromEntryId !== undefined)
                .filter((entry) => entry.mirroredFromSourceId === sourceId)
                .map((entry) => [entry.mirroredFromEntryId!, entry]),
        );

        let added = 0;
        let updated = 0;
        let trashed = 0;
        const now = Date.now();
        for (const original of originals) {
            const existing = copies.get(original.id);
            const content = {
                ...fingerprintFields(original),
            };
            if (!existing) {
                const copy: VaultEntry = {
                    ...structuredClone(original),
                    id: crypto.randomUUID(),
                    sourceId: LOCAL_SOURCE_ID,
                    origin: "kv",
                    syncWithEnte: false,
                    syncState: "local-only",
                    syncTargetSourceIds: [],
                    syncTargetSourceId: undefined,
                    enteEntityId: undefined,
                    syncBase: undefined,
                    lastSyncedAt: undefined,
                    enteDetach: undefined,
                    enteTombstone: undefined,
                    retiredEnteLinks: undefined,
                    trashedAt: null,
                    mirroredFromEntryId: original.id,
                    mirroredFromSourceId: sourceId,
                    createdAt: now,
                    updatedAt: now,
                };
                await saveEntry(vault, copy, 0);
                added++;
            } else if (!contentEquals(existing, content)) {
                await saveEntry(
                    vault,
                    {
                        ...existing,
                        ...content,
                        updatedAt: Math.max(now, existing.updatedAt + 1),
                    },
                    vault.entries.get(existing.id)!.revision,
                );
                updated++;
            }
        }
        const liveIds = new Set(originals.map((entry) => entry.id));
        for (const [originalId, copy] of copies) {
            if (liveIds.has(originalId) || copy.trashedAt != null) continue;
            await saveEntry(
                vault,
                {
                    ...copy,
                    trashedAt: now,
                    updatedAt: Math.max(now, copy.updatedAt + 1),
                },
                vault.entries.get(copy.id)!.revision,
            );
            trashed++;
        }
        return { added, updated, trashed, total: originals.length };
    });

/** The OTP payload a mirrored copy has to match; everything else is local. */
const fingerprintFields = (entry: VaultOtp) => ({
    issuer: entry.issuer,
    account: entry.account,
    secret: entry.secret,
    type: entry.type,
    digits: entry.digits,
    period: entry.period,
    algorithm: entry.algorithm,
    ...(entry.counter === undefined ? {} : { counter: entry.counter }),
});

const contentEquals = (entry: VaultEntry, content: ReturnType<typeof fingerprintFields>) =>
    entry.issuer === content.issuer &&
    entry.account === content.account &&
    entry.secret === content.secret &&
    entry.type === content.type &&
    entry.digits === content.digits &&
    entry.period === content.period &&
    entry.algorithm === content.algorithm &&
    entry.counter === content.counter;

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
        settings: { revision: 0, value: {} },
        settingsWrites: Promise.resolve(),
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
        // Preferences come from the vault, not from this browser. A failure here
        // must not keep the codes off the screen: the UI falls back to its
        // defaults and the next save rewrites them.
        try {
            const { settings, revision } = await readSettings(
                vaultApi.getSettings,
                vault.vaultId,
                key,
            );
            check();
            vault.settings = { revision, value: settings };
        } catch (error) {
            if (attempt !== generation) throw error;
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

/**
 * Entries are written to this deployment's vault and may be pointed at one or
 * more Ente sources. The reason a target list has to be explicit, and the reason
 * a copy must not carry one, is in `types.ts` (`syncTargetSourceIds`,
 * `mirroredFromEntryId`).
 */
const targetList = (sourceIds: string[] | undefined) => [
    ...new Set((sourceIds ?? []).filter(Boolean)),
];

export const addEntry = (
    otp: VaultOtp,
    syncTargetSourceIds: string[] = [],
) =>
    change(async (vault) => {
        const targets = targetList(syncTargetSourceIds);
        assertTargets(vault, targets);
        const now = Date.now();
        const entry: VaultEntry = {
            ...normalizeOtp(structuredClone(otp)),
            id: crypto.randomUUID(),
            sourceId: LOCAL_SOURCE_ID,
            syncTargetSourceIds: targets,
            syncTargetSourceId: targets[0],
            syncWithEnte: targets.length > 0,
            syncState: targets.length ? "pending" : "local-only",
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

function assertTargets(vault: UnlockedVault | undefined, sourceIds: string[]) {
    for (const sourceId of sourceIds) {
        if (vault?.providers.get(sourceId)?.type !== "ente")
            throw new Error("Unknown Ente source");
    }
}

/**
 * Set the sources an entry is written to.
 *
 * Removing a target keeps the mapping accounted for: the old Ente link goes onto
 * `retiredEnteLinks` so the engine can detach it instead of leaving an orphan,
 * and re-adding that target later reuses the recorded entity rather than
 * creating a second remote copy.
 *
 * A mirrored copy cannot be retargeted. It exists because another entry named
 * this source, and letting it name further sources is exactly the chain the
 * copy marker rules out.
 */
export const setSyncTargets = (id: string, sourceIds: string[]) => {
    const targets = targetList(sourceIds);
    assertTargets(active, targets);
    return editEntry(id, (entry) => {
        if (entry.mirroredFromEntryId !== undefined)
            throw new Error("A mirrored copy cannot be synced further");
        const current = targetList(
            entry.syncTargetSourceIds ??
                (entry.syncTargetSourceId ? [entry.syncTargetSourceId] : []),
        );
        if (
            current.length === targets.length &&
            current.every((sourceId) => targets.includes(sourceId))
        )
            return entry;

        const removed = current.filter((sourceId) => !targets.includes(sourceId));
        const links = entry.retiredEnteLinks ?? [];
        // Only the source this entry's remote mapping belongs to needs a link.
        if (
            entry.enteEntityId &&
            entry.syncTargetSourceId &&
            removed.includes(entry.syncTargetSourceId) &&
            !entry.enteTombstone
        ) {
            links.push({
                sourceId: entry.syncTargetSourceId,
                entityId: entry.enteEntityId,
                version: entry.syncBase?.enteVersion,
                choice: entry.enteDetach,
            });
        }
        const added = targets.filter((sourceId) => !current.includes(sourceId));
        const reused = links.find((link) => added.includes(link.sourceId));
        entry.retiredEnteLinks = links.filter((link) => link !== reused);
        entry.syncTargetSourceIds = targets;
        entry.syncTargetSourceId = reused?.sourceId ?? targets[0];
        if (reused) entry.enteEntityId = reused.entityId;
        else if (!entry.syncTargetSourceId || !targets.includes(entry.syncTargetSourceId)) {
            entry.enteEntityId = undefined;
            entry.enteTombstone = undefined;
        }
        entry.syncBase = undefined;
        entry.lastSyncedAt = undefined;
        entry.enteDetach = undefined;
        entry.syncWithEnte = targets.length > 0;
        entry.syncState = targets.length ? "pending" : "local-only";
        return entry;
    });
};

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
