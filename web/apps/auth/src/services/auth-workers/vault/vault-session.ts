import { APIError } from "@/components/auth-workers/api";
import {
    getVaultStatusIfAvailable,
    initializeVault,
    isVaultConflictError,
    listVaultEntries,
    probeVaultUnlocked,
    unlockVault,
} from "./api";
import type { VaultEntry, VaultStatus } from "./types";
import { useVaultSession as useVaultSessionImpl } from "./use-vault-session";

/**
 * The vault's unlock state, held in memory only.
 *
 * The rules, in the order they matter:
 *
 * 1. A password lives in this module's `unlocked` record and nowhere else. It
 *    is never written to storage, a cookie, a URL or a log, and it is dropped
 *    by `lock()` the moment the user asks for it or signs out.
 * 2. The login screen cannot know a password; it can only know that the user
 *    typed one. `setPendingPassword` is the handover: it keeps the value just
 *    long enough for the vault screen to unlock with it, and `unlock()` drops
 *    the pending copy whether it succeeded or failed.
 * 3. An unlocked vault stays unlocked for the lifetime of the page. A reload
 *    starts at the unlock prompt again, because the password is gone and the
 *    entries cannot be decrypted without it.
 *
 * Line A owns the derivation and the ciphertext. This module only decides when
 * a call may be made and what "locked" means to the screens.
 */

export interface VaultSession {
    password: string;
    unlockedAt: number;
}

/** What a screen may render about the lock: never the password. */
export type UnlockedAt = number | null;

let pendingPassword: string | undefined;
let unlocked: VaultSession | undefined;
let snapshot: UnlockedAt = null;
const listeners = new Set<() => void>();

const publish = () => {
    const next = unlocked?.unlockedAt ?? null;
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of listeners) listener();
};

export const onUnlockChange = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const vaultUnlockedAt = (): UnlockedAt => snapshot;

/** Reads the handover and drops it; the caller is now its only holder. */
const takePendingPassword = () => {
    const password = pendingPassword;
    pendingPassword = undefined;
    return password;
};

/** Called by the login screen after the administrator sign-in succeeds. */
export const setPendingPassword = (password: string) => {
    pendingPassword = password;
};

export const hasPendingPassword = () => pendingPassword !== undefined;

/** The password a request may use: the unlocked one, else the pending one. */
export const vaultPasswordForRequest = (): string | undefined =>
    unlocked?.password ?? pendingPassword;

export const isUnlocked = () => unlocked !== undefined;

/**
 * Drops the password without publishing a lock change. Used by the demo harness,
 * which needs a clean slate without waking the screens it is about to drive.
 */
export const clearVaultPassword = () => {
    unlocked = undefined;
    pendingPassword = undefined;
};

export const markUnlocked = (password: string) => {
    unlocked = { password, unlockedAt: Date.now() };
    pendingPassword = undefined;
    publish();
};

/**
 * Drops every copy of the password. Called on logout, on an explicit lock, and
 * by a failed unlock that has already consumed the pending value.
 */
export const lock = () => {
    unlocked = undefined;
    pendingPassword = undefined;
    publish();
};

export type VaultFailure =
    "invalid" | "not_initialized" | "network" | "unknown";

/** The question the vault screen asks first, before it can render anything. */
export interface VaultAvailability {
    /** `undefined` when the Worker does not serve vault routes at all. */
    status: VaultStatus | undefined;
    /** True when the admin password was handed over but was the wrong one. */
    unlockFailed: boolean;
    /** True when the Worker accepted a read, so this tab needs no password. */
    alreadyUnlocked: boolean;
}

/**
 * Reads the vault status, and unlocks with the pending password when the login
 * screen handed one over. Resolves to the state the screen should render:
 * uninitialized, locked, or unlocked (which the store publishes).
 */
export const prepareVault = async (): Promise<VaultAvailability> => {
    const status = await getVaultStatusIfAvailable();
    if (!status?.initialized)
        return { status, unlockFailed: false, alreadyUnlocked: false };

    // The handover is consumed here: it is the only moment it is needed, and
    // keeping it would leave a password in memory that nothing will clear.
    const password = takePendingPassword();
    if (!password) {
        // No password in this tab, but the Worker may still consider the session
        // unlocked. When it does, a read succeeds and the list renders; when it
        // refuses, the screen shows the unlock prompt. Guessing either way would
        // show a password field over an open vault, or an empty grid over an
        // encrypted one.
        const alreadyUnlocked = await probeVaultUnlocked();
        return { status, unlockFailed: false, alreadyUnlocked };
    }

    try {
        await unlockVault(password);
        markUnlocked(password);
        return { status, unlockFailed: false, alreadyUnlocked: true };
    } catch (e) {
        lock();
        // A 409/401 here is the case worth naming: the vault exists, the
        // password was accepted by the login form, and the vault still refused
        // it. On a shared account that means the vault was created with a
        // different password than the administrator signs in with.
        if (isVaultConflictError(e))
            return { status, unlockFailed: true, alreadyUnlocked: false };
        throw e;
    }
};

export const unlockWithPassword = async (
    password: string,
): Promise<{ ok: true } | { ok: false; failure: VaultFailure }> => {
    try {
        await unlockVault(password);
        markUnlocked(password);
        return { ok: true };
    } catch (e) {
        return { ok: false, failure: failureFor(e) };
    }
};

/**
 * Maps a Worker refusal to something a screen can say. A network failure is
 * `fetch` throwing before any status exists, which is the only case that is not
 * an `APIError`.
 */
const failureFor = (e: unknown): VaultFailure => {
    if (!(e instanceof APIError)) return "network";
    if (e.status == 404) return "not_initialized";
    if (
        e.status == 400 ||
        e.status == 401 ||
        e.status == 403 ||
        e.status == 409
    )
        return "invalid";
    return "unknown";
};

export const createVaultWithPassword = async (
    password: string,
): Promise<
    { ok: true; status: VaultStatus } | { ok: false; failure: VaultFailure }
> => {
    try {
        const status = await initializeVault(password);
        markUnlocked(password);
        return { ok: true, status };
    } catch (e) {
        return { ok: false, failure: failureFor(e) };
    }
};

/** Reads every entry. Throws when the vault is locked or the Worker refuses. */
export const readVaultEntries = async (): Promise<VaultEntry[]> => {
    const password = vaultPasswordForRequest();
    if (!password) throw new Error("Vault is locked");
    return await listVaultEntries(password);
};

/**
 * React binding for the state above. Screens import the session module and get
 * both halves, so there is one import for "is the vault unlocked":
 *
 *     const unlockedAt = useVaultSession();
 */
export const useVaultSession = useVaultSessionImpl;
