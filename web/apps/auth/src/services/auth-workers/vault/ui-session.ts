import type { VaultEntry, VaultOtp } from "./types";
import { VaultApiError, vaultApi } from "./vault-api";
import {
    applyLockPolicy,
    getEntries,
    hasPendingPassword,
    initialize,
    isUnlocked,
    pinAvailable,
    resumeUnlocked,
    unlock,
    unlockWithPin,
    updateEntry,
    updateMetadata,
    whyLocked,
} from "./vault-session";

export type { VaultEntry, VaultStatus } from "./types";
export {
    trashEntry as deleteVaultEntry,
    lock,
    lockForReason,
} from "./vault-session";
export type { LockReason } from "./vault-session";
export {
    applyLockPolicy,
    isUnlocked,
    pinAvailable as pinAvailableNow,
    whyLocked,
};

export const getVaultStatusIfAvailable = vaultApi.status;

/**
 * Prepares the vault screen after a reload.
 *
 * Order matters: the status call also tells us the administrator session is
 * still alive, so a session that ended locks the vault before anything local is
 * touched. Only then is the sealed key reopened, and only when the vault was
 * closed by a reload rather than by hand.
 */
export async function prepareVault() {
    const status = await vaultApi.status();
    let unlockFailed = false;
    if (status.initialized && !isUnlocked()) {
        if (hasPendingPassword()) {
            try {
                await unlock();
            } catch {
                unlockFailed = true;
            }
        } else if (whyLocked() !== "manual") {
            const resumed = await resumeUnlocked();
            if (!resumed.resumed) unlockFailed = false;
        }
    }
    const ready = isUnlocked();
    return {
        status,
        unlockFailed,
        alreadyUnlocked: ready,
        masterOnly: whyLocked() === "manual",
        pinAvailable: ready ? false : await pinAvailable(),
    };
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
    if (!entry || entry.type !== "hotp") throw new Error("HOTP entry missing");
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

export type PinFailure =
    "invalid" | "locked" | "master_required" | "network" | "format" | "unknown";

/**
 * PIN unlock for the locked screen. The session module owns the attempt
 * accounting; this only maps the outcome for the UI, and never reports a lock
 * as a wrong PIN so the copy can say what to do next.
 */
export async function unlockWithPinCode(
    pin: string,
): Promise<
    | { ok: true }
    | {
          ok: false;
          failure: PinFailure;
          attemptsRemaining?: number;
          lockedUntil?: number;
      }
> {
    try {
        const result = await unlockWithPin(pin);
        if (result.ok) return { ok: true };
        return {
            ok: false,
            failure: result.failure,
            ...("attemptsRemaining" in result && {
                attemptsRemaining: result.attemptsRemaining,
            }),
            ...("lockedUntil" in result && { lockedUntil: result.lockedUntil }),
        };
    } catch (e) {
        return {
            ok: false,
            failure: e instanceof VaultApiError ? "network" : "unknown",
        };
    }
}
