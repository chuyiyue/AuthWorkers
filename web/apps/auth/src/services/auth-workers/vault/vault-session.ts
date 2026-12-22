import { inspectDataHealth } from "../sync/data-health";
/**
 * The vault, opened by the account sign-in.
 *
 * Roye 2026-12-22 09:11 removed the vault password and the PIN: 「本来有账户密码
 * 就行了」. So there is nothing to derive, nothing to prompt for and nothing to
 * lock with — the administrator session is the only credential. The coordinator's
 * 09:12 ruling fixes how the key reaches the tab: the Worker keeps the master key
 * wrapped under `SESSION_SECRET` in KV, and hands it to any valid session
 * (`GET /vault/key`). This module fetches it, keeps it in memory for the page
 * load, and drops it on sign-out.
 *
 * What that means, said plainly because the report has to say it too:
 *
 * - The Worker can unwrap the master key. It still holds no entry, no secret and
 *   no plaintext: entries are boxes this client writes, and decryption happens
 *   only here.
 * - The account password is the single line of defence, and the threat model
 *   changed to match. That is her decision, stated in the brief.
 * - A refresh, a new tab and another device all open the vault while the session
 *   is valid. Nothing is stored in the browser: no key, no unlock flag, no lock
 *   setting.
 *
 * The one thing that survives from the old design is that a vault created before
 * the change still has its key sealed under its old vault password. The first
 * visit to such a vault asks for that password exactly once, unwraps the key,
 * and files it under the session — see `migrate`.
 */
import log from "ente-base/log";
import {
    createSyncHistoryRecorder,
    readSyncHistory,
    syncHistoryFromMirror,
    type SyncHistoryEntry,
    type SyncHistoryRecordInput,
    type SyncTrigger,
} from "../sync/history";
import {
    createVaultEnvelope,
    decryptEntry,
    encryptEntry,
    newVaultKey,
    sealVaultEnvelope,
    unwrapLegacyEnvelope,
} from "./crypto";
import { forgetDevice, purgeLegacyVaultStorage } from "./device-storage";
import type { EnteBinding } from "./ente-session-storage";
import type {
    createEnteSessionStore,
    EnteRestoration,
    RestoreEnteSessionOptions,
} from "./ente-sessions";
import { normalizeOtp } from "./otp";
import {
    LOCAL_SOURCE_ID,
    MAX_BATCH,
    sourceModeOf,
    type EnteDetachChoice,
    type EnteProvider,
    type SourceMode,
    type VaultEntry,
    type VaultOtp,
    type VaultProvider,
} from "./types";
import {
    encryptSettings,
    normalizeSettings,
    readSettings,
    type UiSettings,
} from "./ui-settings";
import { vaultApi, VaultApiError } from "./vault-api";

interface UnlockedVault {
    abort: AbortController;
    /** The master key, in memory only, zeroed the moment the vault closes. */
    key: Uint8Array;
    vaultId: string;
    displayName?: string;
    entries: Map<string, { entry: VaultEntry; revision: number }>;
    enteSessions?: Promise<ReturnType<typeof createEnteSessionStore>>;
    restoration?: Promise<Record<string, EnteRestoration>>;
    providers: Map<string, VaultProvider>;
    liveEntries: Map<string, VaultEntry[]>;
    /** UI preferences as stored server-side, and their plaintext cache. */
    settings: { revision: number; value: UiSettings };
    settingsWrites: Promise<unknown>;
    syncHistoryRecorder: ReturnType<typeof createSyncHistoryRecorder>;
}

let active: UnlockedVault | undefined;
let generation = 0;
let mutating = false;
const lockListeners = new Set<() => void>();
const syncHistoryListeners = new Set<() => void>();

/** Fires whenever the vault opens or closes, so the screens can re-render. */
export function subscribeToLock(listener: () => void) {
    lockListeners.add(listener);
    return () => {
        lockListeners.delete(listener);
    };
}

/** Fires after a sync history entry has been saved to KV. */
export function subscribeSyncHistory(listener: () => void) {
    syncHistoryListeners.add(listener);
    return () => {
        syncHistoryListeners.delete(listener);
    };
}

const notifyLock = () => {
    for (const listener of lockListeners) listener();
};

const notifySyncHistory = () => {
    for (const listener of syncHistoryListeners) listener();
};

function sourceDisplayName(vault: UnlockedVault | undefined, sourceId: string) {
    const label = vault?.settings.value.sourceLabels?.[sourceId]?.name;
    if (label) return label;
    const provider = vault?.providers.get(sourceId);
    if (provider?.displayName) return provider.displayName;
    return sourceId === LOCAL_SOURCE_ID ? "KV" : sourceId;
}

export function getSourceDisplayName(sourceId: string) {
    return sourceDisplayName(active, sourceId);
}

/**
 * Append one sync record to the encrypted KV history.
 *
 * Fire-and-forget safe: errors are swallowed and logged inside the recorder so
 * a history write failure can never break or block the sync itself.
 */
export function recordSyncHistory(
    input: SyncHistoryRecordInput,
): Promise<void> {
    const vault = active;
    if (!vault) return Promise.resolve();
    return vault.syncHistoryRecorder.record(input);
}

/** Read and decrypt the latest sync history entries from KV (newest first). */
export async function fetchSyncHistory(): Promise<SyncHistoryEntry[]> {
    const vault = active;
    if (!vault) throw new Error("The vault is not open yet");
    const { entries } = await readSyncHistory(
        vaultApi.getSyncHistory,
        vault.vaultId,
        vault.key,
    );
    assertActive(vault);
    return entries;
}

/**
 * Called when the login screen receives a session.
 *
 * There is no password to keep any more, so this only clears what an older
 * version of this app might have left in the browser. The unlock itself happens
 * when the vault screen opens and asks the Worker for the key.
 */
export function startSession() {
    purgeLegacyVaultStorage();
    close();
}

/** Sign-out: the key in memory goes, and any device identity with it. */
export function endSession() {
    close();
    forgetDevice();
}

/** Drops the key and every derived copy. Nothing here is persisted. */
export function lock() {
    close();
}

function close() {
    generation++;
    active?.abort.abort();
    active?.key.fill(0);
    active?.entries.clear();
    active = undefined;
    forgetDevice();
    notifyLock();
}

// Metadata editing uses the administrator session, whichever screen asks.
export const updateMetadata = vaultApi.updateMetadata;

export const isUnlocked = () => active !== undefined;
export const getVaultDisplayName = () => active?.displayName;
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

export function saveSettings(
    patch: Partial<UiSettings> | ((current: UiSettings) => Partial<UiSettings> | undefined),
) {
    const vault = active;
    if (!vault) return Promise.reject(new Error("The vault is not open yet"));
    const run = async () => {
        let lastError: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
            const { settings, revision } = await readSettings(
                vaultApi.getSettings,
                vault.vaultId,
                vault.key,
            );
            assertActive(vault);
            const delta = typeof patch === "function" ? patch(settings) : patch;
            if (!delta) {
                vault.settings = { revision, value: settings };
                return { ...settings };
            }
            const next = normalizeSettings({
                ...settings,
                ...delta,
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

function listEntries(trashed: boolean, sourceId?: string) {
    if (!active) return [];
    const vault = active;
    const live = [...vault.liveEntries.values()].flat();
    return [...getSyncEntries().map(({ entry }) => entry), ...live]
        .map((entry) => {
            // A display-only source is shown from memory and never from a KV
            // row. A name set while the source mirrored, or while it was still
            // bound to another account, must not surface here.
            const provider = vault.providers.get(entry.sourceId);
            if (sourceModeOf(provider) !== "display") return entry;
            const { issuer, account, type } = entry;
            return {
                ...structuredClone(entry),
                issuer,
                account,
                type,
                displayOnly: true,
            };
        })
        .filter((entry) => {
            const provider = vault.providers.get(entry.sourceId);
            return (
                entry.displayOnly ||
                sourceModeOf(provider) === "mirror" ||
                provider?.disconnected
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
/**
 * Switch a source between showing its codes and mirroring them into the vault.
 *
 * The mode is part of the source record (encrypted with the vault, like the
 * name), so the change travels with the data and not with this browser. Nothing
 * is deleted when a source stops mirroring: the copies it already produced stay
 * in the vault until the user deletes them, because a mode switch is a policy
 * change, not a delete.
 *
 * The remote branch had a second switch (`setSourceMode` with a keep/delete
 * answer for the KV backup); this one replaces it. The engine reads the mode
 * through `sourceModeOf`, which treats an unset mode as `mirror` — the same
 * meaning the remote `backup` value had — so records written by either branch
 * land on the same behaviour.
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
        // A display-only source never keeps live rows around a mode switch.
        vault.liveEntries.delete(id);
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
export const mirrorSourceIntoVault = (
    sourceId: string,
    trigger: SyncTrigger = "manual",
) =>
    change(async (vault) => {
        const provider = vault.providers.get(sourceId);
        if (!provider || provider.type !== "ente")
            throw new Error("Unknown Ente source");
        if (sourceModeOf(provider) !== "mirror")
            throw new Error("This source is display-only");

        const sourceName = sourceDisplayName(vault, sourceId);
        try {
            const rows = [...vault.entries.values()];
            // What the last pull left for this source. Display-only sources are
            // read straight from Ente and never persisted here, and a run that
            // just finished has its rows in this map rather than in KV — so the
            // mirror has to read both or it would copy the previous run's data.
            const live = (vault.liveEntries.get(sourceId) ?? []).map(
                (entry) => ({ entry }),
            );
            const candidates = [...rows, ...live];
            const originals = candidates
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
                const content = { ...fingerprintFields(original) };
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
            const result = { added, updated, trashed, total: originals.length };
            void recordSyncHistory(
                syncHistoryFromMirror({
                    sourceId,
                    sourceName,
                    trigger,
                    counts: result,
                }),
            );
            return result;
        } catch (error) {
            void recordSyncHistory(
                syncHistoryFromMirror({
                    sourceId,
                    sourceName,
                    trigger,
                    failure: { kind: "vault" },
                }),
            );
            throw error;
        }
    });

/**
 * The one path a user's explicit "sync this source" takes.
 *
 * Reading Ente and copying into this vault are two halves of one instruction,
 * and opening a page no longer runs either, so the order is fixed here: pull
 * from Ente first, then mirror what was just pulled. Without the pull the mirror
 * would copy the rows left over from the previous run and report a success the
 * screen has no reason to believe.
 *
 * A display-only source is pulled and not mirrored — that is what "show only"
 * means, so it is not an error. A pull that fails, expires or is revoked throws
 * an `EnteSyncError` carrying the restoration, and nothing is mirrored: the
 * caller shows the reason and the vault keeps the codes it already had.
 */
export const syncEnteSource = async (
    sourceId: string,
    trigger: SyncTrigger = "manual",
) => {
    const restoration = await restoreEnteSession(sourceId, trigger);
    // `restored` is the only status that means the pull actually finished: the
    // other four are the reasons it did not, and they are what the caller shows.
    if (restoration.status !== "restored") throw new EnteSyncError(restoration);
    const provider = active?.providers.get(sourceId);
    if (!provider) throw new Error("Unknown Ente source");
    if (sourceModeOf(provider) !== "mirror") return;
    await mirrorSourceIntoVault(sourceId, trigger);
};

/** A pull that ended somewhere other than a finished run, as an error. */
export class EnteSyncError extends Error {
    constructor(readonly restoration: EnteRestoration) {
        super(`Ente sync did not run (${restoration.status})`);
        this.name = "EnteSyncError";
    }
}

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

const contentEquals = (
    entry: VaultEntry,
    content: ReturnType<typeof fingerprintFields>,
) =>
    entry.issuer === content.issuer &&
    entry.account === content.account &&
    entry.secret === content.secret &&
    entry.type === content.type &&
    entry.digits === content.digits &&
    entry.period === content.period &&
    entry.algorithm === content.algorithm &&
    entry.counter === content.counter;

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
    if (snapshot.displayName !== undefined)
        vault.displayName = snapshot.displayName;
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
    const snapshotProviders = new Set<string>();
    for (const provider of snapshot.providers ?? []) {
        snapshotProviders.add(provider.id);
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
    // A snapshot that raced the provider registration must not erase a source
    // this tab already has open, nor the rows loaded from its partition.
    for (const [id, provider] of vault.providers) {
        if (id === LOCAL_SOURCE_ID || providers.has(id)) continue;
        providers.set(id, provider);
    }
    for (const [id, row] of vault.entries) {
        if (entries.has(id) || row.entry.sourceId === LOCAL_SOURCE_ID) continue;
        if (snapshotProviders.has(row.entry.sourceId)) continue;
        if (!providers.has(row.entry.sourceId)) continue;
        entries.set(id, row);
    }
    check();
    vault.providers = providers;
    vault.entries = entries;
}

/**
 * Opens the vault for a signed-in tab.
 *
 * There is no password and nothing to prove: the request itself carries the
 * administrator session, and the Worker answers with the master key wrapped for
 * that session. The key lives in this module's memory for the page load and is
 * gone when the tab closes or signs out.
 *
 * It is called on every first paint, so a refresh, a second tab and another
 * device all land on the same screen without a prompt.
 */
export async function unlock() {
    const attempt = ++generation;
    const handover = await vaultApi.key();
    const key = new Uint8Array(
        Uint8Array.from(atob(handover.key), (char) => char.charCodeAt(0)),
    );
    handover.key = "";
    if (key.length !== 32) {
        key.fill(0);
        throw new Error("The vault key is damaged");
    }
    try {
        const snapshot = await vaultApi.get();
        if (snapshot.envelope.vaultId !== handover.vaultId) {
            throw new Error("The vault changed while it was opening");
        }
        return await mount(snapshot, key, attempt);
    } catch (error) {
        key.fill(0);
        throw error;
    }
}

/** Shared tail of every open path: load the entries, then publish. */
async function mount(
    snapshot: Awaited<ReturnType<typeof vaultApi.get>>,
    key: Uint8Array,
    attempt: number,
) {
    const vaultId = snapshot.envelope.vaultId;
    const vault: UnlockedVault = {
        key,
        abort: new AbortController(),
        vaultId,
        entries: new Map(),
        providers: new Map(),
        liveEntries: new Map(),
        settings: { revision: 0, value: {} },
        settingsWrites: Promise.resolve(),
        syncHistoryRecorder: createSyncHistoryRecorder({
            vaultId,
            key,
            get: vaultApi.getSyncHistory,
            put: vaultApi.putSyncHistory,
            isConflict: (error) =>
                error instanceof VaultApiError &&
                error.code === "SYNC_HISTORY_CONFLICT",
            assertActive: () => assertActive(vault),
            onUpdated: () => notifySyncHistory(),
            onError: (error) => {
                if (attempt !== generation) return;
                log.warn("Failed to record sync history", error);
            },
        }),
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
        // Opening the vault reads this deployment's own records and stops
        // there: the stored Ente sessions are read for their state, never
        // replayed against Ente. Syncing is a button (or a binding), so a first
        // paint costs no Ente request and writes no sync history (Roye
        // 2026-12-22 19:14).
        if (ids.length) {
            vault.restoration = Promise.all(
                ids.map(async (id) => {
                    try {
                        return [
                            id,
                            await restoreEnteSession(id, "open", {
                                sync: false,
                            }),
                        ] as const;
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
        notifyLock();
        return vault;
    } catch (error) {
        key.fill(0);
        if (active === vault) active = undefined;
        throw error;
    }
}

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** The label the Worker reads the key record by; a name, not a credential. */
export type VaultOpenFailure =
    "migration" | "missing" | "unreadable" | "network" | "damaged";

const damagedVaultCodes = new Set([
    "VAULT_META_DAMAGED",
    "VAULT_INDEX_MISSING",
    "VAULT_SOURCE_DAMAGED",
    "VAULT_KEY_MISSING",
    "VAULT_KEY_CONFLICT",
    "VAULT_UID_MISMATCH",
]);

const damagedVaultMessages = new Set([
    "The vault changed while it was opening",
    "Vault changed while loading. Try again.",
    "Vault identity changed",
    "Vault source mismatch",
    "Duplicate vault entry ID",
    "Vault entry failed authentication or is damaged",
]);

const isDamagedVaultError = (error: unknown) =>
    (error instanceof VaultApiError && damagedVaultCodes.has(error.code)) ||
    (error instanceof Error && damagedVaultMessages.has(error.message));

/**
 * Opens the vault, or says what the screen has to ask for instead.
 *
 * Five outcomes:
 *
 * - `ok` — the key came back and the entries are loaded;
 * - `migration` — this vault predates the change and still has its key sealed
 *   under the vault password it was created with;
 * - `missing` — there is no vault at all;
 * - `unreadable` — the key record exists but the deployment secret no longer
 *   opens it, which no amount of typing will fix;
 * - `damaged` — the metadata, index or key record is missing or inconsistent,
 *   so the screens offer the confirmed rebuild path.
 */
export async function prepareVault(): Promise<
    | { status: "ok"; initialised: true }
    | { status: "migration"; initialised: true }
    | { status: "missing"; initialised: false }
    | { status: "unreadable"; initialised: true }
    | { status: "damaged"; initialised: true }
> {
    let status;
    try {
        status = await vaultApi.status();
    } catch (error) {
        if (isDamagedVaultError(error)) {
            close();
            return { status: "damaged", initialised: true };
        }
        throw error;
    }
    if (!status.initialized) {
        close();
        return { status: "missing", initialised: false };
    }
    if (status.damaged) {
        close();
        return { status: "damaged", initialised: true };
    }
    if (status.migrated === false) {
        close();
        return { status: "migration", initialised: true };
    }
    if (active) return { status: "ok", initialised: true };
    try {
        await unlock();
        return { status: "ok", initialised: true };
    } catch (error) {
        close();
        const code = (error as { code?: string } | undefined)?.code;
        if (code === "VAULT_KEY_UNREADABLE")
            return { status: "unreadable", initialised: true };
        if (isDamagedVaultError(error))
            return { status: "damaged", initialised: true };
        throw error;
    }
}

/**
 * Rebuilds the vault after the user confirmed the destructive action.
 *
 * The reset clears every `vault:` key on the Worker and then runs the normal
 * first-run creation, so the rebuilt vault already opens with the session; the
 * caller goes straight to the Ente binding flow from there. Nothing is deleted
 * unless the explicit confirmation has already happened in the UI.
 */
export async function rebuildVault(): Promise<
    { ok: true } | { ok: false; failure: CreateVaultFailure }
> {
    close();
    try {
        await vaultApi.reset();
    } catch (error) {
        const status = (error as { status?: number } | undefined)?.status;
        return {
            ok: false,
            failure: status === 409 || status === 503 ? "conflict" : "network",
        };
    }
    return await createVault();
}

export type CreateVaultFailure = "conflict" | "network" | "unreadable";

/**
 * Creates a vault and opens it.
 *
 * No vault password is set: the master key is generated here, sealed into an
 * envelope nobody can open, and filed under the account sign-in in the same
 * request. Once that returns, every signed-in visit opens the vault.
 */
export async function createVault(): Promise<
    { ok: true } | { ok: false; failure: CreateVaultFailure }
> {
    close();
    const key = newVaultKey();
    const attempt = generation;
    try {
        const envelope = await createVaultEnvelope(key);
        try {
            await vaultApi.putKey({
                key: base64(key),
                vaultId: envelope.vaultId,
                envelope,
                wrap: {
                    ciphertext: envelope.ciphertext,
                    nonce: envelope.nonce,
                },
            });
        } catch (error) {
            const status = (error as { status?: number } | undefined)?.status;
            return {
                ok: false,
                failure:
                    status === 409 || status === 503 ? "conflict" : "network",
            };
        }
        if (attempt !== generation) return { ok: false, failure: "network" };
        await unlock();
        return { ok: true };
    } finally {
        key.fill(0);
    }
}

export type MigrationFailure = "invalid" | "conflict" | "network";

/**
 * The one-time migration of a vault created before the change.
 *
 * The old envelope is sealed under the vault password, which is the only thing
 * that can open it — so the user types that password one last time, here, and
 * never again. `unwrapLegacyEnvelope` does the unwrapping with the same
 * Argon2id and XChaCha20-Poly1305 the vault always used; nothing new is
 * invented.
 *
 * What is written, and in which order, is what makes this safe:
 *
 * 1. the key is re-wrapped into a fresh envelope nobody can open;
 * 2. the Worker files the key and swaps the envelope in one request;
 * 3. only then is the vault marked migrated, and only then does this tab open.
 *
 * Until step 2 commits, the stored envelope is still the old one, so a wrong
 * password, a dropped connection or a closed tab leaves the vault exactly as it
 * was and the password still works. A failure at any point is retried by
 * typing the password again.
 */
export async function migrate(
    legacyPassword: string,
): Promise<{ ok: true } | { ok: false; failure: MigrationFailure }> {
    if (!legacyPassword) return { ok: false, failure: "invalid" };
    let snapshot;
    try {
        snapshot = await vaultApi.get();
    } catch {
        return { ok: false, failure: "network" };
    }
    const key = await unwrapLegacyEnvelope(
        legacyPassword,
        snapshot.envelope,
    ).catch(() => undefined);
    if (!key) return { ok: false, failure: "invalid" };
    const attempt = ++generation;
    try {
        const envelope = await sealVaultEnvelope(snapshot.envelope, key);
        try {
            await vaultApi.putKey({
                key: base64(key),
                vaultId: snapshot.envelope.vaultId,
                envelope,
                wrap: {
                    ciphertext: envelope.ciphertext,
                    nonce: envelope.nonce,
                },
            });
        } catch (error) {
            const status = (error as { status?: number } | undefined)?.status;
            return {
                ok: false,
                failure:
                    status === 409
                        ? "conflict"
                        : status === 400
                          ? "invalid"
                          : "network",
            };
        }
        if (attempt !== generation) return { ok: false, failure: "network" };
        await unlock();
        return { ok: true };
    } finally {
        key.fill(0);
    }
}

async function change<T>(
    operation: (vault: UnlockedVault) => Promise<T>,
): Promise<T> {
    const vault = active;
    if (!vault) throw new Error("The vault is not open yet");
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
 *
 * A target list is a choice of destination, not an upload: `pending` says the
 * row is waiting for the user to send it (`exportEntry`), and nothing sends it on
 * its own. Roye 19:21 rule 3.
 */
const targetList = (sourceIds: string[] | undefined) => [
    ...new Set((sourceIds ?? []).filter(Boolean)),
];

export const addEntry = (otp: VaultOtp, syncTargetSourceIds: string[] = []) =>
    change(async (vault) => {
        const targets = targetList(syncTargetSourceIds);
        assertTargets(vault, targets);
        const selected = targets;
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
        // The remote branch copies an entry into its other KV partitions
        // (`syncDestinationIds`), which is a local fan-out on this deployment's
        // own store. Nothing here touches Ente: pointing an entry at an Ente
        // source is a target list, and a target list is not an upload — Roye
        // 19:21 rule 3 makes sending one code a separate, explicit action per
        // entry (`exportEntry`), so an edit never queues a remote write.
        if (
            !entry.syncSourceEntry &&
            (entry.syncDestinationIds || current.entry.syncDestinationIds)
        )
            await reconcileCopies(vault, entry);
        return saved;
    });
}

/**
 * Keep the KV copies of one entry in step with it.
 *
 * `syncDestinationIds` names other partitions of this deployment's vault, so
 * this is a local copy: those rows are KV rows, they carry no Ente mapping, and
 * they never become a way to write to somebody else's account. A copy that names
 * an Ente source stays `local-only` and is never handed to the engine as a row
 * that needs sending — Roye 19:21 rule 3 sends one explicitly chosen entry, and a
 * copy is not one.
 */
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
            // A copy is never a pending remote write, whichever partition it
            // lives in.
            syncState: "local-only",
            syncWithEnte: false,
        };
        await saveEntry(vault, next, revision);
    }
    for (const sourceId of destinations) {
        const target = vault.providers.get(sourceId);
        if (!target || target.disconnected || target.mode === "display")
            continue;
        const { otp } = copyFields(entry);
        const now = Date.now();
        await saveEntry(
            vault,
            {
                ...otp,
                id: crypto.randomUUID(),
                sourceId,
                origin: sourceId === LOCAL_SOURCE_ID ? "kv" : "ente",
                syncSourceEntry: entry.id,
                syncTargetSourceId: undefined,
                syncWithEnte: false,
                syncState: "local-only",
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

        const removed = current.filter(
            (sourceId) => !targets.includes(sourceId),
        );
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
        else if (
            !entry.syncTargetSourceId ||
            !targets.includes(entry.syncTargetSourceId)
        ) {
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

const nextTime = (entry: VaultEntry) =>
    Math.max(Date.now(), entry.updatedAt + 1);

/**
 * Save an edit to an entry.
 *
 * Destinations are not part of an edit any more: the target list has its own
 * route (`setSyncTargets`), because changing it also has to account for the
 * remote link it retires. `destinations` stays in the signature so a caller
 * written against the remote branch still compiles; it is applied through the
 * same `applyDestinations` policy that branch used.
 */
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

/**
 * The remote branch's destination policy, kept for `updateEntry`.
 *
 * It writes `syncDestinationIds` directly: the caller has already decided, so
 * the retired-link bookkeeping in `setSyncTargets` does not run here.
 */
function applyDestinations(entry: VaultEntry, destinations: string[]) {
    if (entry.displayOnly || entry.syncSourceEntry || entry.syncCopyOf)
        throw new Error("This entry cannot be synced");
    const selected = targetList(destinations);
    for (const sourceId of selected) {
        const target = active?.providers.get(sourceId);
        if (
            sourceId === entry.sourceId ||
            !target ||
            target.disconnected ||
            sourceModeOf(target) === "display"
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

function assertTargets(vault: UnlockedVault | undefined, sourceIds: string[]) {
    for (const sourceId of sourceIds) assertTarget(vault, sourceId);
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
    if (!vault) throw new Error("The vault is not open yet");
    return () => assertActive(vault);
}

async function enteSessions() {
    const vault = active;
    if (!vault) throw new Error("The vault is not open yet");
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
                {
                    getSourceName: (id) => sourceDisplayName(vault, id),
                    recordHistory: (entry) => {
                        void vault.syncHistoryRecorder.record(entry);
                    },
                },
            ),
    ));
}

export async function dryRunDataHealth() {
    const verify = bindSyncSession();
    const rows = getSyncEntries();
    const sources = getProviders()
        .filter(({ type, disconnected }) => type === "ente" && !disconnected)
        .map(({ id }) => ({ sourceId: id, name: getSourceDisplayName(id) }));
    const store = sources.length ? await enteSessions() : undefined;
    const result = await inspectDataHealth(rows, sources, (id) =>
        store!.readHealth(id),
    );
    verify();
    return result;
}

export const waitForEnteRestoration = () =>
    active?.restoration ?? Promise.resolve({});
export const restoreEnteSession = async (
    id: string,
    // The default is the one trigger a run can be recorded under when a caller
    // does not say: a page open never reaches here, because the open path passes
    // `sync: false` and the user's own actions pass what really happened.
    trigger: SyncTrigger = "manual",
    options?: RestoreEnteSessionOptions,
) => (await enteSessions()).restore(id, trigger, options);
export const getEnteRestoration = async (id: string) =>
    (await enteSessions()).state(id);

/**
 * Send exactly one vault entry to exactly one Ente source it targets.
 *
 * This is the only call in this module that can write to Ente, and it is only
 * reachable from a screen that names one row and one target — there is no
 * "send everything" form of it, no scan, no hook that calls it. Roye 19:21 rule
 * 3, and the reason the brief wants the engine to have one channel instead of a
 * bulk one.
 *
 * The checks happen twice on purpose: here, against the live vault, so the
 * caller gets a plain error naming what is wrong; and again inside the engine,
 * against the row it is about to write, so the transport cannot be reached by a
 * path that skipped this one.
 */
export async function exportEntryToSource(
    entryId: string,
    targetSourceId: string,
    options: { confirmClaim?: boolean } = {},
): Promise<
    | { ok: true; outcome: "created" | "updated" | "claimed"; sourceId: string }
    | { ok: false; failure: EnteExportFailure }
> {
    const vault = active;
    if (!vault) return { ok: false, failure: "locked" };
    const row = vault.entries.get(entryId);
    if (!row) return { ok: false, failure: "missing" };
    const entry = row.entry;
    if (targetSourceId === entry.sourceId)
        return { ok: false, failure: "own-source" };
    const provider = vault.providers.get(targetSourceId);
    if (!provider || provider.type !== "ente" || provider.disconnected)
        return { ok: false, failure: "unknown-target" };
    if (sourceModeOf(provider) === "display")
        return { ok: false, failure: "display-target" };
    if (entry.displayOnly) return { ok: false, failure: "display-entry" };
    if (entry.mirroredFromEntryId || entry.syncSourceEntry)
        return { ok: false, failure: "copy-entry" };
    if (entry.sourceId !== LOCAL_SOURCE_ID)
        return { ok: false, failure: "not-kv-entry" };
    if (entry.trashedAt != null) return { ok: false, failure: "trashed" };
    if (!entry.syncWithEnte) return { ok: false, failure: "target-selection" };
    const targets = targetList(
        entry.syncTargetSourceIds ??
            (entry.syncTargetSourceId ? [entry.syncTargetSourceId] : []),
    );
    if (!targets.includes(targetSourceId))
        return { ok: false, failure: "target-selection" };
    const engine = (await enteSessions()).engine(targetSourceId);
    if (!engine) return { ok: false, failure: "not-bound" };
    try {
        const result = await engine.exportEntry({
            entryId,
            sourceId: targetSourceId,
            intent: "single-entry",
            confirmClaim: options.confirmClaim,
        });
        return { ok: true, outcome: result.outcome, sourceId: targetSourceId };
    } catch (error) {
        log.error("Failed to send one entry to Ente", error);
        return { ok: false, failure: "failed" };
    }
}

/** Why one explicit send was refused, so the screen can say which. */
export type EnteExportFailure =
    | "locked"
    | "missing"
    | "own-source"
    | "unknown-target"
    | "display-target"
    | "display-entry"
    | "copy-entry"
    | "not-kv-entry"
    | "trashed"
    | "target-selection"
    | "not-bound"
    | "failed";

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
