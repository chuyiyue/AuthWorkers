import type { VaultEntry, VaultOtp } from "./types";
import { VaultApiError, vaultApi } from "./vault-api";
import {
    getEntries,
    hasPendingPassword,
    initialize,
    isUnlocked,
    unlock,
    updateEntry,
    updateMetadata,
} from "./vault-session";

export type { VaultEntry, VaultStatus } from "./types";
export { trashEntry as deleteVaultEntry, lock } from "./vault-session";
export { isUnlocked };

export const getVaultStatusIfAvailable = vaultApi.status;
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

export function advanceHotpCounter(id: string) {
    const entry = getEntries().find((item) => item.id === id);
    if (entry?.type !== "hotp") throw new Error("HOTP entry missing");
    return updateEntry(id, { ...entry, counter: (entry.counter ?? 0) + 1 });
}

export const isVaultConflictError = (error: unknown) =>
    (error as { status?: number } | undefined)?.status === 409;

export async function updateVaultMeta({
    name,
    note,
}: {
    name: string;
    note: string;
}) {
    const saved = await updateMetadata({ displayName: name, note });
    return { name: saved.displayName ?? "", note: saved.note ?? "" };
}

export type VaultMeta = Awaited<ReturnType<typeof updateVaultMeta>>;
export type VaultEntryInput = VaultOtp;
export type VaultEntryType = VaultOtp["type"];
export type VaultOTPAlgorithm = VaultOtp["algorithm"];
export type VaultEntryFields = Omit<VaultOtp, "secret" | "tags" | "note"> & {
    tags: NonNullable<VaultEntry["tags"]>;
    note: string;
};
