import type { VaultEntry, VaultOtp } from "./types";
import type { UiSettings } from "./ui-settings";
import { VaultApiError, vaultApi } from "./vault-api";
import {
    createVault,
    getEntries,
    getSettings,
    isUnlocked,
    migrate,
    prepareVault,
    rebuildVault,
    refreshSettings,
    saveSettings,
    unlock,
    updateEntry,
    updateMetadata,
    type CreateVaultFailure,
    type MigrationFailure,
} from "./vault-session";

/**
 * What the vault screens call.
 *
 * The thin layer between `/vault` and the session module: it maps service
 * outcomes onto the four things a screen can show — the code list, the "create
 * your vault" screen, the one-time migration prompt, and an error — and it
 * never mentions a vault password, a PIN or a lock policy, because none of
 * those exist any more.
 */
export type { VaultEntry, VaultStatus } from "./types";
export { trashEntry as deleteVaultEntry, lock } from "./vault-session";
export { isUnlocked };

export const getVaultStatusIfAvailable = vaultApi.status;

/**
 * Prepares the vault screen after a load.
 *
 * One request decides everything: the Worker is signed in (or this call would
 * have failed with 401 before it reached here), and the status says whether
 * there is a vault and whether it already opens with the session. Nothing is
 * asked of the user unless the vault predates the change.
 */
export { prepareVault };

export type { CreateVaultFailure, MigrationFailure };

/** What a screen needs to know before it can show codes. */
export type VaultReadiness =
    | { status: "ok" }
    | { status: "migration" }
    | { status: "unreadable" }
    | { status: "damaged" }
    | { status: "failed"; failure: CreateVaultFailure };

/**
 * The vault this signed-in account uses, created on the way in if there is none.
 *
 * A single-user deployment has exactly one vault. Asking its owner to "create"
 * it put a setup step between the sign-in and the codes, so the first visit now
 * initializes it silently: `prepareVault` says there is none, and this call
 * files one under the session before the list renders. Existing vaults are
 * untouched; the one-time migration still returns `migration` so the vault
 * screen can ask for its old password.
 */
export async function ensureVaultReady(): Promise<VaultReadiness> {
    const prepared = await prepareVault();
    if (prepared.status !== "missing")
        return prepared.status === "ok"
            ? { status: "ok" }
            : { status: prepared.status };

    try {
        const created = await createVault();
        return created.ok
            ? { status: "ok" }
            : { status: "failed", failure: created.failure };
    } catch (error) {
        return {
            status: "failed",
            failure:
                error instanceof VaultApiError && error.status === 401
                    ? "network"
                    : "conflict",
        };
    }
}

/**
 * The one-time migration, as the screen sees it.
 *
 * A wrong vault password is `invalid` and costs nothing: the stored envelope is
 * untouched, so the next attempt with the right one simply works. Everything
 * else is retryable too, which is why the screen keeps the button enabled.
 */
export async function migrateVault(
    legacyPassword: string,
): Promise<{ ok: true } | { ok: false; failure: MigrationFailure }> {
    try {
        return await migrate(legacyPassword);
    } catch {
        return { ok: false, failure: "network" };
    }
}

/** Re-opens the vault for this tab; the login flow calls it on first paint. */
export const openVault = unlock;

/** Confirmed rebuild: clears only this deployment's vault and initializes it. */
export { rebuildVault };

export const updateVaultEntry = updateEntry;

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

/** UI preferences live in the vault; see `ui-settings.ts` for why. */
export const getUiSettings = getSettings;
export const saveUiSettings = saveSettings;
export const refreshUiSettings = refreshSettings;
export type { UiSettings };
export const getVaultStatus = vaultApi.status;
export {
    getEntries,
    getProviders,
    getVaultDisplayName,
    mirrorSourceIntoVault,
    setProviderMode,
    syncEnteSource,
    isUnlocked as vaultUnlocked,
} from "./vault-session";

export type VaultMeta = Awaited<ReturnType<typeof updateVaultMeta>>;
export type VaultEntryInput = VaultOtp;
export type VaultEntryType = VaultOtp["type"];
export type VaultOTPAlgorithm = VaultOtp["algorithm"];
export type VaultEntryFields = Omit<VaultOtp, "secret" | "tags" | "note"> & {
    tags: NonNullable<VaultEntry["tags"]>;
    note: string;
};
