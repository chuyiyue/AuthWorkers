import {
    decryptTorig,
    deriveAccountKey,
    deviceId as deriveDeviceId,
    deviceMarker,
    encryptTorig,
    freshAccountKdf,
    torigLabel,
} from "./account-key";
import { forgetDevice, purgeLegacyVaultStorage } from "./device-storage";
import {
    createVaultEnvelope,
    decryptEntry,
    encryptEntry,
    rewrapVaultEnvelope,
    unwrapVaultKey,
} from "./crypto";
import type { EnteBinding } from "./ente-session-storage";
import type { EnteRestoration, createEnteSessionStore } from "./ente-sessions";
import { normalizeOtp } from "./otp";
import {
    createPinBox,
    derivePinKey,
    freshPinKdf,
    isPinFormat,
    openPinBox,
    pinTag,
    type PinTagLabels,
} from "./pin";
import {
    LOCAL_SOURCE_ID,
    MAX_BATCH,
    normalizeLockPolicy,
    PIN_MAX_ITERATIONS,
    PIN_MIN_ITERATIONS,
    type EnteDetachChoice,
    type EnteProvider,
    sourceModeOf,
    type SourceMode,
    type VaultEntry,
    type VaultEnvelope,
    type VaultLockPolicy,
    type VaultOtp,
    type VaultPinBox,
    type VaultProvider,
    type VaultRuntimeState,
} from "./types";
import {
    encryptSettings,
    normalizeSettings,
    readSettings,
    type UiSettings,
} from "./ui-settings";
import { isLockedOut, policyDeadline } from "./unlock-policy";
import { vaultApi, VaultApiError } from "./vault-api";

interface UnlockedVault {
    abort: AbortController;
    /** The envelope this session unwrapped, needed for a rewrap. */
    envelope: VaultEnvelope;
    enteSessions?: Promise<ReturnType<typeof createEnteSessionStore>>;
    restoration?: Promise<Record<string, EnteRestoration>>;
    providers: Map<string, VaultProvider>;
    liveEntries: Map<string, VaultEntry[]>;
    key: Uint8Array;
    vaultId: string;
    entries: Map<string, { entry: VaultEntry; revision: number }>;
    /** UI preferences as stored server-side, and their plaintext cache. */
    settings: { revision: number; value: UiSettings };
    settingsWrites: Promise<unknown>;
}

/**
 * The vault password, in memory only.
 *
 * It is the one secret this tab holds between calls. The vault keys everything
 * that is not the data key off it — the account key, the device name, the PIN
 * treats it as the root — and this browser stores none of it, so the password
 * arrives from the login screen and is dropped when the session ends. Nothing
 * sends it back to the Worker and no endpoint can return it, which is why a
 * fresh page load asks for the master password and a route change does not.
 */
let vaultPassword: string | undefined;

/**
 * A password this page load has already proved to the vault's keys.
 *
 * It exists so typing a password again for an action that needs the *current*
 * one (a password change) does not have to be proved twice in one call. It is
 * not a place to keep the administrator sign-in secret: `startSession` only
 * uses the login password directly, so the highest-value secret of the page is
 * held in exactly one variable and clearing it clears it everywhere.
 */
const verifiedPasswords: string[] = [];

/**
 * The account kdf is public and shared, and it has to be *stable*: the device
 * name is derived from it, so a different salt on the next page load would name
 * a different browser and lose the PIN. It is a fixed, well-known salt on
 * purpose — it is not there to slow anyone down, the password's own entropy and
 * the PBKDF2 work factor are, and the value has to survive a reload with nothing
 * stored in the browser.
 */
let accountKdf = freshAccountKdf();

/**
 * Adopts the kdf the Worker reports. The Worker hands back the one it stored on
 * the first login, so an older browser and a newer one agree on the names.
 */
export function adoptAccountKdf(kdf: { salt: string; iterations: number }) {
    if (typeof kdf.salt === "string" && Number.isSafeInteger(kdf.iterations))
        accountKdf = { salt: kdf.salt, iterations: kdf.iterations };
}

/* -------------------------------------------------------------------------- */
/* Identity                                                                   */
/* -------------------------------------------------------------------------- */

/** The account key for the password held in memory, if there is one. */
async function currentAccountKey() {
    if (!vaultPassword) return undefined;
    return await deriveAccountKey(vaultPassword, accountKdf);
}

/**
 * The device id is derived from the account, so a browser with no password in
 * memory can still be told what KV knows about it. It is only a name: the
 * routes that hand out ciphertext also want the account proof.
 */
async function currentDeviceId() {
    const key = await currentAccountKey();
    return key ? await deriveDeviceId(key) : undefined;
}

/* -------------------------------------------------------------------------- */
/* The vault, once open                                                       */
/* -------------------------------------------------------------------------- */

let active: UnlockedVault | undefined;
let pendingPassword: string | undefined;
let generation = 0;
let mutating = false;

/**
 * Why the vault is locked, which decides what can open it again.
 *
 * - `session`: fresh page load or a session that ended. A PIN may unlock it.
 * - `idle` / `hidden`: the lock policy fired. A PIN may unlock it.
 * - `manual`: the user pressed lock. Only the master password may unlock it,
 *   because that is what an explicit lock has to mean.
 */
export type LockReason = "session" | "idle" | "hidden" | "manual";

let lockReason: LockReason = "session";
/**
 * When this tab last interacted, and when it confirms the vault was opened.
 * Both feed the idle rule; neither is a secret, so neither needs storage, and
 * the Worker's `lockAt` still wins when the tab was asleep.
 */
let lastActivityAt = Date.now();
let openedAt = Date.now();
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let listeners: [string, () => void][] | undefined;
const lockListeners = new Set<() => void>();

export const whyLocked = () => lockReason;

const notifyLock = () => {
    for (const listener of lockListeners) listener();
};

/** Fires when the vault locks itself, so the screens can re-render. */
export function subscribeToLock(listener: () => void) {
    lockListeners.add(listener);
    return () => {
        lockListeners.delete(listener);
    };
}

/**
 * The password this tab can use without asking: the vault password while it is
 * open, otherwise the administrator password. `pendingPassword` is what the
 * login screen handed over for a vault that refused it.
 */
const usablePassword = () =>
    verifiedPasswords.at(-1) ?? vaultPassword ?? pendingPassword;

/**
 * Called when the login screen receives a password. Stores it for the page
 * load only, so the vault can be opened without a second prompt, and drops any
 * state from a previous sign-in.
 */
export function startSession({ password }: { password?: string } = {}) {
    purgeLegacyVaultStorage();
    vaultPassword = password;
    // The sign-in password is not copied into `verifiedPasswords`: that list is
    // for a password the vault itself accepted, and keeping the administrator
    // secret in two places only widens the window it can be read from.
    verifiedPasswords.length = 0;
    lock("session");
    // A new sign-in starts a new clock: the previous session's deadline must not
    // decide when this one ends.
    openedAt = Date.now();
    lastActivityAt = openedAt;
}

/**
 * The password this page still holds, if any.
 *
 * It is read, never sent: the sign-out path and the unlock screen ask whether
 * there is one, and no request carries it — the Worker never learns the vault
 * password, in a body, a header or a URL.
 */
export const heldVaultPassword = () => vaultPassword;

/**
 * Adopts a password the vault itself has just proved, after a successful change:
 * the data key is re-wrapped under it, so it is the one this tab should offer
 * the next time an action needs the current password.
 */
export function adoptVaultPassword(password: string | undefined) {
    vaultPassword = password;
}

/** Sign-out: forget the password and the browser's PIN identity. */
export function endSession() {
    stopIdleWatch();
    lock("manual");
    vaultPassword = undefined;
    pendingPassword = undefined;
    verifiedPasswords.length = 0;
    forgetDevice();
}

const stopIdleWatch = () => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = undefined;
    if (listeners) {
        for (const [type, listener] of listeners)
            window.removeEventListener(type, listener);
    }
    listeners = undefined;
};

export const markActivity = () => {
    lastActivityAt = Date.now();
    scheduleIdleLock();
};

/**
 * The idle rule, as configured for the account. The Worker also publishes a
 * `lockAt`; the timer is only the tab's own copy of the same deadline so the
 * vault closes on time rather than on the next request.
 */
function scheduleIdleLock() {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = undefined;
    if (!active) return;
    const policy = lockPolicy();
    if (!policy.idleMinutes) return;
    const deadline = policyDeadline(policy, Math.max(openedAt, lastActivityAt));
    if (deadline === undefined) return;
    idleTimer = setTimeout(
        () => {
            if (!lockedByPolicyNow()) {
                scheduleIdleLock();
                return;
            }
            void lockForReason("idle");
        },
        Math.max(0, deadline - Date.now()),
    );
}

const lockedByPolicyNow = () =>
    isLockedOut(lockPolicy(), {
        openedAt,
        lastActivityAt,
        now: Date.now(),
        ...(lockAtHint !== undefined && { lockAt: lockAtHint }),
    });

/**
 * The Worker's deadline for this browser, refreshed whenever the vault opens or
 * the state is fetched. `undefined` means the tab has no value yet.
 */
let lockAtHint: number | undefined;

/**
 * Watches interaction and tab visibility for the two optional rules. Installed
 * once per unlock; `lock()` removes it, so a locked vault costs nothing.
 */
function startAutoLock() {
    stopIdleWatch();
    const activity = [
        "pointerdown",
        "keydown",
        "touchstart",
        "wheel",
        "focus",
    ];
    listeners = activity.map((type): [string, () => void] => [
        type,
        () => markActivity(),
    ]);
    for (const [type, listener] of listeners)
        window.addEventListener(type, listener, { passive: true });
    scheduleIdleLock();
}

export const currentActivity = () => lastActivityAt;

/** Applies the policy now: used on visibility change and after settings change. */
export async function applyLockPolicy() {
    if (!active) return;
    const policy = lockPolicy();
    if (policy.lockOnHidden && document.visibilityState === "hidden") {
        await lockForReason("hidden");
        return;
    }
    if (lockedByPolicyNow()) {
        await lockForReason("idle");
        return;
    }
    scheduleIdleLock();
}

/** Replaces what the settings screen shows, after a policy change. */
export function adoptLockPolicy(policy: VaultLockPolicy) {
    storedPolicy = normalizeLockPolicy(policy);
    void applyLockPolicy();
}

let storedPolicy: VaultLockPolicy = normalizeLockPolicy(undefined);

export const lockPolicy = (): VaultLockPolicy => storedPolicy;

/**
 * Locks and records why. `manual` and a sign-out also tell KV, so the next
 * master-password unlock is required and the PIN record cannot be used, which
 * is what an explicit lock has to mean.
 */
export async function lockForReason(reason: LockReason) {
    await lock(reason);
}

export const hasPendingPassword = () => vaultPassword !== undefined;

export const setPendingPassword = (password: string | undefined) => {
    pendingPassword = password;
};

/**
 * Drops the key and every derived copy.
 *
 * Nothing on the device has to be cleaned up — there is no stored key — but the
 * policy lock does have one server-side consequence: a `manual` lock marks the
 * device `masterOnly` in KV, and a `session` lock (sign-out, expired session)
 * is written by `endSession`.
 */
export async function lock(reason: LockReason = "session") {
    generation++;
    const wasOpen = active !== undefined;
    pendingPassword = undefined;
    active?.abort.abort();
    active?.key.fill(0);
    active?.entries.clear();
    active = undefined;
    stopIdleWatch();
    lockReason = reason;
    if (reason === "manual") {
        lockAtHint = undefined;
        await markMasterOnly();
    }
    if (wasOpen || reason === "manual") notifyLock();
}

/**
 * Tells KV this browser locked by hand. Best effort: a network failure must not
 * keep the vault open, and the tab is already locked when this runs.
 */
async function markMasterOnly() {
    try {
        const device = await currentDeviceId();
        if (device) await vaultApi.lockNow(device);
    } catch {
        // The tab is locked either way; the next unlock re-syncs the record.
    }
}

/** The password change proof: this tab knows the current vault password. */
export function rememberVerifiedPassword(password: string) {
    if (!verifiedPasswords.includes(password)) verifiedPasswords.push(password);
    if (verifiedPasswords.length > 4) verifiedPasswords.shift();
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

/**
 * Opens the vault with the master password.
 *
 * This is the root of everything: a correct password re-derives the account
 * key, proves the browser to KV, and clears any `masterOnly` flag left by a
 * proactive lock, so the PIN becomes usable again. `remember` is the switch a
 * sign-out uses to keep the device unknown.
 */
export async function unlock(
    password = usablePassword(),
    { remember = true }: { remember?: boolean } = {},
) {
    if (!password) throw new Error("Enter your password to unlock the vault");
    const attempt = ++generation;
    // Keep the previous reason when a lock just happened, so a failed attempt
    // does not silently turn an explicit lock into a PIN-able one.
    const reason = lockReason;
    releaseVault();
    lockReason = reason;
    const snapshot = await vaultApi.get();
    const key = await unwrapVaultKey(password, snapshot.envelope);
    // The envelope is what proves the password. Filing the browser comes after,
    // and it is what separates "a browser KV does not know yet" from "a wrong
    // password": registering derives the device name from the password, so a
    // name KV already holds for a *different* password means this password did
    // not open the vault, and saying so beats letting the next call fail as a
    // network error. A browser with no row is filed on the spot.
    if (remember && !(await registerDevice(password))) {
        key.fill(0);
        throw new Error("Enter your password to unlock the vault");
    }
    pendingPassword = undefined;
    rememberVerifiedPassword(password);
    await recordUnlocked();
    await mount(snapshot, key, attempt);
}

/**
 * Files this browser with KV, under the administrator session.
 *
 * The row holds the account key's name for this browser, the label the PIN tags
 * are built on, and the seed label sealed for the account — no key, no password,
 * no PIN. It is what lets a later page load recognise the browser and offer its
 * PIN, and it is written only while the session proves the caller.
 *
 * @returns `false` when KV holds a row this password does not own — the name it
 * derives belongs to another browser — and `true` otherwise, including for a
 * network failure, which is not evidence about the password.
 */
async function registerDevice(password: string) {
    const accountKey = await deriveAccountKey(password, accountKdf);
    try {
        const [device, marker] = await Promise.all([
            deriveDeviceId(accountKey),
            deviceMarker(accountKey),
        ]);
        const torig = await encryptTorig(accountKey);
        // The pre-check is the one place a wrong password is told apart from an
        // unknown browser, and it answers with a boolean rather than a row.
        const { known } = await vaultApi.knownDevice(device);
        if (!known) {
            const existing = await currentDeviceId();
            if (existing !== undefined && existing !== device) return false;
        }
        await vaultApi.registerDevice({ device, marker, torig });
        return true;
    } catch {
        // A browser KV does not know simply gets the master password next time,
        // and a failed write is not a reason to refuse an unlock the envelope
        // already proved.
        return true;
    } finally {
        accountKey.fill(0);
    }
}

/**
 * Tells KV that this browser opened the vault, and picks up the policy that
 * decides when it closes again.
 *
 * Failing here does not fail the unlock: the vault is open in this tab, and the
 * only cost is that the next reload asks again.
 */
async function recordUnlocked() {
    try {
        const device = await currentDeviceId();
        if (!device) return;
        const runtime = await vaultApi.setUnlockState(device, {
            unlocked: true,
            keep: true,
            masterOnly: false,
        });
        adoptRuntime(runtime);
    } catch {
        // See above.
    }
}

/** Applies the Worker's view of the policy and deadline to this tab. */
export function adoptRuntime(runtime: VaultRuntimeState) {
    storedPolicy = normalizeLockPolicy(runtime.policy);
    lockAtHint = runtime.lockAt > 0 ? runtime.lockAt : undefined;
    if (runtime.openedAt) openedAt = runtime.openedAt;
}

/** Shared tail of every unlock path: load the entries, then publish. */
async function mount(
    snapshot: Awaited<ReturnType<typeof vaultApi.get>>,
    key: Uint8Array,
    attempt: number,
) {
    const vault: UnlockedVault = {
        key,
        abort: new AbortController(),
        vaultId: snapshot.envelope.vaultId,
        envelope: snapshot.envelope,
        entries: new Map(),
        providers: new Map(),
        liveEntries: new Map(),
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
        lockReason = "session";
        openedAt = Date.now();
        lastActivityAt = openedAt;
        startAutoLock();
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
        return vault;
    } catch (error) {
        key.fill(0);
        if (active === vault) active = undefined;
        throw error;
    }
}

/** Drops the open vault without touching local unlock material. */
function releaseVault() {
    active?.abort.abort();
    active?.key.fill(0);
    active?.entries.clear();
    active = undefined;
    stopIdleWatch();
}

export async function initialize(password = pendingPassword) {
    lock("session");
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
        // Two fan-outs share this hook. The remote branch copies an entry into
        // its other KV partitions (`syncDestinationIds`); this branch points an
        // entry at one or more Ente sources (`syncTargetSourceIds`), which the
        // sync engine reads. Either marker can be present on a record, so both
        // run when either changed.
        if (
            !entry.syncSourceEntry &&
            (entry.syncDestinationIds || current.entry.syncDestinationIds)
        )
            await reconcileCopies(vault, entry);
        if (
            !entry.mirroredFromEntryId &&
            (entry.syncTargetSourceIds || current.entry.syncTargetSourceIds)
        )
            await reconcileEnteTargets(vault, entry);
        return saved;
    });
}

/**
 * Re-stamps the entries that are written to an Ente source.
 *
 * `entry` is the row that owns the target list; every row whose
 * `syncTargetSourceId` it covers is verified to still exist and is marked
 * pending so the engine picks it up, and a row whose source the owner no longer
 * targets keeps its content but loses `syncWithEnte`, which is what detaches it
 * (see `retiredEnteLinks` in `setSyncTargets`).
 */
async function reconcileEnteTargets(vault: UnlockedVault, owner: VaultEntry) {
    const targets = new Set(
        targetList(
            owner.syncTargetSourceIds ??
                (owner.syncTargetSourceId ? [owner.syncTargetSourceId] : []),
        ),
    );
    for (const { entry: child, revision } of [...vault.entries.values()]) {
        if (child.id === owner.id) continue;
        if (child.syncTargetSourceId === undefined) continue;
        if (!targets.has(child.syncTargetSourceId)) continue;
        if (child.syncState === "pending" && child.syncWithEnte) continue;
        await saveEntry(
            vault,
            {
                ...child,
                syncWithEnte: true,
                syncState: "pending",
                updatedAt: nextTime(child),
            },
            revision,
        );
    }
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

/* -------------------------------------------------------------------------- */
/* Reload survival                                                            */
/* -------------------------------------------------------------------------- */

export interface ResumedUnlock {
    /** True when the vault reopened without asking for the password again. */
    resumed: boolean;
    /** True when a lock exists that only the master password may clear. */
    masterOnly: boolean;
    /** True when this browser could offer its PIN. */
    pinAvailable: boolean;
}

/** The account password held for this page load, for the unlock screen. */
export const sessionPassword = () => vaultPassword;
export const hasSessionPassword = () => vaultPassword !== undefined;

/**
 * What the vault screen shows after a reload.
 *
 * There is no sealed key to reopen any more: the browser keeps nothing. The
 * page loads fresh, `prepareVault` calls this, and the answer comes from two
 * facts the server already has — the administrator session is alive (the caller
 * proved that by reaching here at all) and KV says this browser may keep the key
 * bound to that session. When both hold, the key is re-derived from the session
 * password, which the session endpoint hands this page load, and the vault opens
 * without a prompt. When the session has ended the caller never gets here, which
 * is what "locks with the session" means.
 *
 * A proactive lock sets `masterOnly` in KV, and that is the one case where the
 * key is refused: the answer says so and the screen asks for the master
 * password.
 */
export async function resumeUnlocked(): Promise<ResumedUnlock> {
    if (active) return { resumed: false, masterOnly: false, pinAvailable: false };
    const password = vaultPassword;
    if (!password)
        return { resumed: false, masterOnly: true, pinAvailable: false };
    const snapshot = await vaultApi.get().catch(() => undefined);
    if (!snapshot)
        return { resumed: false, masterOnly: true, pinAvailable: false };
    try {
        const device = await currentDeviceId();
        if (!device) throw new Error("No account key");
        const runtime = await vaultApi.setUnlockState(device, {
            unlocked: true,
            keep: true,
            masterOnly: false,
        });
        adoptRuntime(runtime);
        if (runtime.masterOnly) {
            lockReason = "manual";
            return { resumed: false, masterOnly: true, pinAvailable: false };
        }
        const key = await unwrapVaultKey(password, snapshot.envelope);
        try {
            const attempt = ++generation;
            await mount(snapshot, key, attempt);
        } catch (error) {
            key.fill(0);
            throw error;
        }
        return { resumed: true, masterOnly: false, pinAvailable: false };
    } catch {
        // The material did not open or the entries did not load: fall through
        // to the prompt instead of reporting a broken vault.
        return { resumed: false, masterOnly: false, pinAvailable: await pinAvailable() };
    }
}

/**
 * The policy, read from KV. The settings screen calls this when it opens; the
 * open vault calls it after every lock, so the effective rule is always the one
 * the account stored, not a copy this tab made.
 */
export async function readLockPolicy(): Promise<VaultLockPolicy> {
    try {
        const { policy } = await vaultApi.lockPolicy();
        storedPolicy = normalizeLockPolicy(policy);
    } catch {
        // Keep whatever the vault already adopted.
    }
    return storedPolicy;
}

/** Stores a new policy in KV and applies it to the open vault at once. */
export async function saveLockPolicy(policy: VaultLockPolicy) {
    const { policy: saved } = await vaultApi.saveLockPolicy(policy);
    adoptLockPolicy(saved);
    return storedPolicy;
}

/* -------------------------------------------------------------------------- */
/* PIN unlock                                                                 */
/* -------------------------------------------------------------------------- */

export interface PinStatus {
    configured: boolean;
    attemptsRemaining: number;
    lockedUntil: number;
    blocked: boolean;
    tainted: boolean;
}

const pinStatus = async (device: string): Promise<PinStatus> => {
    const state = await vaultApi.securityState(device);
    return {
        configured: state.pin.configured,
        attemptsRemaining: state.pin.attemptsRemaining,
        lockedUntil: state.pin.lockedUntil,
        blocked: state.pin.blocked,
        tainted: state.pin.tainted,
    };
};

/**
 * Whether the unlock screen should offer the PIN.
 *
 * Two gates, both server-side: KV must know this browser, and it must hold a
 * usable PIN record for it. `masterOnly` and a blocking attempt count both say
 * no, which is why the screen then asks for the master password.
 */
export async function pinAvailable(): Promise<boolean> {
    if (active) return false;
    if (lockReason === "manual") return false;
    const accountKey = await currentAccountKey();
    if (!accountKey) return false;
    const [device, marker] = await Promise.all([
        deriveDeviceId(accountKey),
        deviceMarker(accountKey),
    ]);
    try {
        const state = await vaultApi.securityState(device);
        adoptRuntime(state.runtime);
        if (state.runtime.masterOnly) return false;
        if (!state.pin.configured || state.pin.blocked) return false;
        if (state.pin.lockedUntil >= Date.now()) return false;
        // The device row belongs to the account, so a second browser on the same
        // account resolves the same row and the same record name. The marker is
        // what tells them apart, and only a browser holding the account key can
        // compute it: a PIN set on another machine must not be offered here.
        return state.pin.deviceMarker === marker && Boolean(state.pin.kdf.salt);
    } catch {
        return false;
    }
}

/** Status for the settings section, always available while signed in. */
export async function readPinStatus() {
    const device = await currentDeviceId();
    if (!device) return undefined;
    return await pinStatus(device);
}

const pinLabels = (marker: string, torig: string): PinTagLabels => ({
    mode: "pin",
    marker,
    torig,
});

/**
 * Unlocks with the PIN.
 *
 * The PIN is only ever a guess against KV: the record is fetched by
 * `HMAC(pin, marker)` and the Worker compares a one-time tag before it returns
 * the sealed key, so a wrong PIN costs a counted attempt and gets nothing back.
 * The device record is created on the first master-password unlock of this
 * browser, which is why a fresh browser has no PIN to offer.
 */
export async function unlockWithPin(pin: string) {
    if (!isPinFormat(pin))
        return { ok: false as const, failure: "format" as const };
    if (lockReason === "manual")
        return { ok: false as const, failure: "master_required" as const };
    if (!vaultPassword)
        return { ok: false as const, failure: "master_required" as const };
    const accountKey = await currentAccountKey();
    const device = accountKey ? await deriveDeviceId(accountKey) : undefined;
    if (!accountKey || !device)
        return { ok: false as const, failure: "master_required" as const };
    const state = await vaultApi
        .securityState(device)
        .catch(() => undefined);
    if (!state || !state.pin.configured)
        return { ok: false as const, failure: "master_required" as const };
    if (state.runtime.masterOnly)
        return { ok: false as const, failure: "master_required" as const };
    if (state.pin.blocked)
        return { ok: false as const, failure: "master_required" as const };
    if (state.pin.lockedUntil > Date.now())
        return {
            ok: false as const,
            failure: "locked" as const,
            lockedUntil: state.pin.lockedUntil,
        };
    const { salt, iterations } = state.pin.kdf;
    // No record, no derivation: a browser with no PIN record has kdf 0 and must
    // be sent to the master password instead of deriving a key from nothing.
    if (!salt || !Number.isSafeInteger(iterations) || iterations <= 0)
        return { ok: false as const, failure: "master_required" as const };
    const marker = state.pin.deviceMarker;
    if (!marker)
        return { ok: false as const, failure: "master_required" as const };
    // The record lives under the account's device row, so another browser on the
    // same account sees it too. The marker names this browser alone; when it is
    // not ours the PIN was set elsewhere and cannot be used here.
    if (marker !== (await deviceMarker(accountKey)))
        return { ok: false as const, failure: "master_required" as const };
    // The labels are the record's own: the marker names it, and the seed label
    // goes inside the one-time tag. Both come back with the account key.
    const torig = state.pin.torig
        ? await decryptTorig(state.pin.torig, accountKey).catch(() => undefined)
        : undefined;
    if (!torig)
        return { ok: false as const, failure: "master_required" as const };
    const derived = await derivePinKey(pin, { salt, iterations });
    let box: VaultPinBox;
    try {
        const tag = await pinTag(derived, pinLabels(marker, torig));
        box = await vaultApi.readPin(device, tag);
    } catch (error) {
        const code = (error as { code?: string } | undefined)?.code;
        const lockedUntil = (
            error as { lockedUntil?: number } | undefined
        )?.lockedUntil;
        const attemptsRemaining = (
            error as { attemptsRemaining?: number } | undefined
        )?.attemptsRemaining;
        if (code === "PIN_LOCKED")
            return {
                ok: false as const,
                failure: "locked" as const,
                lockedUntil,
            };
        if (code === "PIN_BLOCKED")
            return { ok: false as const, failure: "master_required" as const };
        if (code === "CHALLENGE_NOT_FOUND" || code === "PIN_INVALID")
            return {
                ok: false as const,
                failure: "invalid" as const,
                attemptsRemaining,
            };
        return { ok: false as const, failure: "network" as const };
    } finally {
        derived.fill(0);
    }
    const snapshot = await vaultApi.get().catch(() => undefined);
    if (!snapshot) return { ok: false as const, failure: "network" as const };
    const key = await openPinBox(
        pin,
        { ...box, salt, iterations },
        snapshot.envelope.vaultId,
    ).catch(() => undefined);
    if (!key) return { ok: false as const, failure: "invalid" as const };
    try {
        await recordUnlocked();
        const attempt = ++generation;
        releaseVault();
        await mount(snapshot, key, attempt);
        return { ok: true as const };
    } catch {
        key.fill(0);
        return { ok: false as const, failure: "network" as const };
    }
}

/**
 * Creates or replaces the PIN. Only allowed while the vault is open, so the
 * caller has already proved the master password in this tab.
 */
export async function setPin(pin: string) {
    const vault = active;
    if (!vault) throw new Error("Unlock the vault first");
    if (!isPinFormat(pin)) throw new Error("Invalid PIN length");
    const accountKey = await currentAccountKey();
    if (!accountKey) throw new Error("Unlock the vault first");
    const device = await deriveDeviceId(accountKey);
    const known = await vaultApi.securityState(device);
    const marker = known.pin.deviceMarker;
    if (!marker) throw new Error("This browser needs the master password first");
    const torig = await encryptTorig(accountKey);
    // The kdf comes from KV when the record already exists, so a changed PIN
    // keeps the same derivation parameters; the first PIN picks fresh ones.
    const kdf = known.pin.kdf.salt
        ? {
              salt: known.pin.kdf.salt,
              iterations: clampIterations(known.pin.kdf.iterations),
          }
        : freshPinKdf();
    const box = await createPinBox(
        pin,
        vault.key,
        vault.vaultId,
        pinLabels(marker, torigLabel()),
        kdf,
    );
    // The record is filed under its own tag, which is what a guess computes:
    // the marker is only the label mixed into that tag, never the name.
    return await vaultApi.writePin(device, box.tag, torig, box, box);
}

/** Turns PIN unlock off for this browser and deletes the record from KV. */
export async function removePin() {
    const accountKey = await currentAccountKey();
    if (!accountKey) throw new Error("Unlock the vault first");
    const device = await deriveDeviceId(accountKey);
    const known = await vaultApi.securityState(device);
    // The record is named by its own tag; without one there is nothing to
    // delete and the next master-password unlock files a fresh record anyway.
    if (!known.pin.pinName) return;
    await vaultApi.deletePin(device, known.pin.pinName);
}

const clampIterations = (value: number) =>
    Number.isSafeInteger(value)
        ? Math.min(Math.max(value, PIN_MIN_ITERATIONS), PIN_MAX_ITERATIONS)
        : PIN_MIN_ITERATIONS;

/* -------------------------------------------------------------------------- */
/* Change password                                                            */
/* -------------------------------------------------------------------------- */

export type ChangePasswordFailure =
    | "invalid"
    | "mismatch"
    | "weak"
    | "locked"
    | "conflict"
    | "network";

/**
 * Changes the master password by re-wrapping the data key under a new one.
 *
 * Entry ciphertext is untouched: the data key does not change, only the KEK
 * that protects it. Nothing on the server is written until the new envelope is
 * fully built, and the Worker swaps it in one write guarded by the base vault
 * id, so a failure leaves the old password working. The PIN box wraps the same
 * data key under the PIN, so it stays valid across the change.
 */
export async function changePassword(
    oldPassword: string,
    newPassword: string,
): Promise<{ ok: true } | { ok: false; failure: ChangePasswordFailure }> {
    const vault = active;
    if (!vault) return { ok: false, failure: "locked" };
    if (!newPassword) return { ok: false, failure: "weak" };
    // The old password must open the very envelope this tab loaded; checking it
    // against the live envelope keeps a second tab's change from being undone.
    const snapshot = await vaultApi.get();
    if (snapshot.envelope.vaultId !== vault.vaultId)
        return { ok: false, failure: "conflict" };
    const key = await unwrapVaultKey(oldPassword, snapshot.envelope).catch(
        () => undefined,
    );
    if (!key) return { ok: false, failure: "invalid" };
    try {
        if (key.length !== vault.key.length) {
            return { ok: false, failure: "invalid" };
        }
        if (!equalBytes(key, vault.key))
            return { ok: false, failure: "invalid" };
        const envelope = await rewrapVaultEnvelope(
            newPassword,
            snapshot.envelope,
            vault.key,
        );
        try {
            await vaultApi.replaceEnvelope(envelope, snapshot.envelope.vaultId);
        } catch (error) {
            const status = (error as { status?: number } | undefined)?.status;
            return {
                ok: false,
                failure:
                    status === 409
                        ? "conflict"
                        : status === 401 || status === 403
                          ? "locked"
                          : "network",
            };
        }
        vault.envelope = envelope;
        // The account key follows the new password, so the browser asks for it
        // again next time; the open tab re-seats it now.
        adoptVaultPassword(newPassword);
        await recordUnlocked();
        return { ok: true };
    } finally {
        key.fill(0);
    }
}

const equalBytes = (a: Uint8Array, b: Uint8Array) => {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
    return diff === 0;
};
