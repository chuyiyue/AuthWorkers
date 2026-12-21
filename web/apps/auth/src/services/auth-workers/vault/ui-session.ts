import { vaultApi } from "./vault-api";
import {
    addEntry,
    getEntries,
    initialize,
    isUnlocked,
    refreshEntries,
    unlock,
    updateEntry,
    updateMetadata,
} from "./vault-session";
import type { VaultEntry, VaultOtp } from "./types";

export { lock, trashEntry as deleteVaultEntry } from "./vault-session";

export const getVaultStatusIfAvailable = vaultApi.status;
export { isUnlocked };
export type { VaultStatus, VaultEntry } from "./types";
export const readVaultEntries = async () => {
    await refreshEntries();
    return getEntries();
};

export async function prepareVault() {
    const status = await vaultApi.status();
    let unlockFailed = false;
    if (status.initialized && !isUnlocked()) {
        try {
            await unlock();
        } catch {
            unlockFailed = true;
        }
    }
    return { status, unlockFailed, alreadyUnlocked: isUnlocked() };
}

export type VaultFailure = "unknown" | "invalid" | "network" | "not_initialized";

export async function unlockWithPassword(password: string) {
    try {
        await unlock(password);
        return { ok: true } as const;
    } catch {
        return { ok: false, failure: "invalid" } as const;
    }
}

export async function createVaultWithPassword(password: string) {
    await initialize(password || undefined);
    return { ok: true } as const;
}

export const createVaultEntry = (otp: VaultOtp) => addEntry(otp, false);
export const updateVaultEntry = updateEntry;

export function advanceHotpCounter(id: string) {
    const entry = getEntries().find((item) => item.id === id);
    if (!entry || entry.type !== "hotp") throw new Error("HOTP entry missing");
    return updateEntry(id, { ...entry, counter: (entry.counter ?? 0) + 1 });
}

export const listVaultEntries = getEntries;
export const isVaultConflictError = (error: unknown) =>
    (error as { status?: number } | undefined)?.status === 409;

export async function getVaultMeta() {
    const { displayName, note } = await vaultApi.status();
    return { name: displayName ?? "", note: note ?? "" };
}

export async function updateVaultMeta({ name, note }: { name: string; note: string }) {
    const saved = await updateMetadata({ displayName: name, note });
    return { name: saved.displayName ?? "", note: saved.note ?? "" };
}

export type VaultMeta = Awaited<ReturnType<typeof getVaultMeta>>;
export type VaultEntryInput = VaultOtp;
export type VaultEntryType = VaultOtp["type"];
export type VaultOTPAlgorithm = VaultOtp["algorithm"];
export type VaultEntryFields = Omit<VaultOtp, "secret" | "tags" | "note"> & {
    tags: NonNullable<VaultEntry["tags"]>;
    note: string;
};
