import { VaultApiError, vaultApi } from "./vault-api";
import {
    getEntries,
    getSettings,
    initialize,
    hasPendingPassword,
    isUnlocked,
    refreshSettings,
    saveSettings,
    unlock,
    updateEntry,
    updateMetadata,
} from "./vault-session";
import type { UiSettings } from "./ui-settings";
import type { VaultEntry, VaultOtp } from "./types";

export { lock, trashEntry as deleteVaultEntry } from "./vault-session";

export const getVaultStatusIfAvailable = vaultApi.status;
export { isUnlocked };
export type { VaultStatus, VaultEntry } from "./types";
export async function prepareVault() {
    const status = await vaultApi.status();
    let unlockFailed = false;
    if (status.initialized && !isUnlocked() && hasPendingPassword()) {
        try {
            await unlock();
        } catch {
            unlockFailed = true;
        }
    }
    return { status, unlockFailed, alreadyUnlocked: isUnlocked() };
}

export type VaultFailure =
    "unknown" | "invalid" | "network" | "not_initialized";

export async function unlockWithPassword(password: string) {
    try {
        await unlock(password);
        return { ok: true } as const;
    } catch (error) {
        const failure: VaultFailure =
            error instanceof VaultApiError && error.status === 404
                ? "not_initialized"
                : error instanceof Error &&
                    error.message.startsWith("Incorrect vault password")
                  ? "invalid"
                  : "network";
        return { ok: false, failure } as const;
    }
}

export async function createVaultWithPassword(password: string) {
    await initialize(password || undefined);
    return { ok: true } as const;
}

export const updateVaultEntry = updateEntry;

/** UI preferences live in the vault; see `ui-settings.ts` for why. */
export const getUiSettings = getSettings;
export const saveUiSettings = saveSettings;
export const refreshUiSettings = refreshSettings;
export type { UiSettings };
export const getVaultStatus = vaultApi.status;
export {
    getEntries,
    getProviders,
    isUnlocked as vaultUnlocked,
    mirrorSourceIntoVault,
    setProviderMode,
} from "./vault-session";

export function advanceHotpCounter(id: string) {
    const entry = getEntries().find((item) => item.id === id);
    if (!entry || entry.type !== "hotp") throw new Error("HOTP entry missing");
    return updateEntry(id, { ...entry, counter: (entry.counter ?? 0) + 1 });
}

export const isVaultConflictError = (error: unknown) =>
    (error as { status?: number } | undefined)?.status === 409;

/**
 * Rename the vault itself. Only the name is editable: the note field went with
 * the data source note (round four), so the request carries one field and the
 * Worker's plaintext whitelist does not grow.
 */
export async function updateVaultMeta({ name }: { name: string }) {
    const saved = await updateMetadata({ displayName: name });
    return { name: saved.displayName ?? "" };
}

export type VaultMeta = Awaited<ReturnType<typeof updateVaultMeta>>;
export type VaultEntryInput = VaultOtp;
export type VaultEntryType = VaultOtp["type"];
export type VaultOTPAlgorithm = VaultOtp["algorithm"];
export type VaultEntryFields = Omit<VaultOtp, "secret" | "tags" | "note"> & {
    tags: NonNullable<VaultEntry["tags"]>;
    note: string;
};
