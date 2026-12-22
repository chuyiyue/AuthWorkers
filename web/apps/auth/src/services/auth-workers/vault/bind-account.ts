import { updateSavedLocalUser } from "ente-accounts/services/accounts-db";
import { removeAuthToken } from "ente-base/token";
import type { SourceMode } from "./types";
import { ensureVaultReady } from "./ui-session";
import { vaultApi, VaultApiError } from "./vault-api";
import {
    getProviders,
    isUnlocked,
    restoreEnteSession,
    saveEnteProvider,
    saveEnteSession,
} from "./vault-session";

export type BindingFailure =
    "vault-unavailable" | "session-disabled" | "not-persisted" | "write-failed";

/**
 * A binding failure the screen has to show instead of swallowing.
 *
 * The binding is the one place where the Ente token and the vault record are
 * written together, so a failure has to be visible and retryable: pretending it
 * worked leaves the user with codes that vanish on the next load.
 */
export class BindingError extends Error {
    constructor(
        readonly code: BindingFailure,
        message: string,
    ) {
        super(message);
        this.name = "BindingError";
    }
}

const bindingFailure = (error: unknown, fallback: BindingFailure) => {
    if (error instanceof BindingError) return error;
    const code =
        error instanceof VaultApiError && error.status === 409
            ? "write-failed"
            : fallback;
    return new BindingError(
        code,
        error instanceof Error ? error.message : "Ente binding failed",
    );
};

/**
 * Link the just-signed-in Ente account to the vault.
 *
 * The caller picks the mode before signing in, because the choice decides
 * whether this account's codes are copied into the vault at all. `display`
 * shows them straight from Ente and never writes a KV copy; `mirror` copies
 * them into this account's own KV partition on each sync.
 *
 * The vault is prepared here rather than assumed to be open in this tab: a
 * fresh tab, a refresh in the middle of the Ente sign-in, or a vault that was
 * just initialized all have no in-memory key even though the KV vault is fine.
 * After the writes the record is read back so a binding that never reached KV
 * rejects with a visible error.
 */
export async function bindVerifiedEnteAccount(
    accountId: number,
    email: string,
    token: string,
    masterKey: string,
    bindingMode: SourceMode = "display",
) {
    const readiness = await ensureVaultReady().catch((error) => {
        throw bindingFailure(error, "vault-unavailable");
    });
    if (readiness.status !== "ok" || !isUnlocked())
        throw new BindingError(
            "vault-unavailable",
            `The vault is not ready (${readiness.status})`,
        );
    // Ente's account ID is stable when the display name or email changes.
    const hash = new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(`auth-workers:ente-account:${accountId}`),
        ),
    );
    const bytes = hash.slice(0, 16);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) =>
        byte.toString(16).padStart(2, "0"),
    ).join("");
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    const existing = getProviders().find((provider) => provider.id === id);
    // Always upsert the provider record. The in-memory provider can predate a
    // KV reset, and skipping the write then leaves the binding missing from
    // the Worker even though this tab still shows it.
    try {
        await saveEnteProvider({
            id,
            displayName: email,
            disconnected: false,
            mode: existing?.mode ?? bindingMode,
        });
    } catch (error) {
        throw bindingFailure(error, "write-failed");
    }
    let persistedSession: boolean;
    try {
        persistedSession = await saveEnteSession(id, { token, masterKey });
    } catch (error) {
        throw bindingFailure(error, "write-failed");
    }
    if (!persistedSession)
        throw new BindingError(
            "session-disabled",
            "Ente session sync is switched off for this source",
        );
    let providerStored = false;
    let sessionStored = false;
    try {
        const snapshot = await vaultApi.get();
        providerStored =
            snapshot.providers?.some((provider) => provider.id === id) ?? false;
        const session = await vaultApi.getEnteSession(id);
        sessionStored = !session.enabled || session.box !== null;
    } catch (error) {
        throw bindingFailure(error, "write-failed");
    }
    if (!providerStored || !sessionStored)
        throw new BindingError(
            "not-persisted",
            "The Ente binding was not saved to the vault",
        );
    await removeAuthToken();
    updateSavedLocalUser({
        token: undefined,
        encryptedToken: undefined,
        pqEncryptedToken: undefined,
    });
    sessionStorage.removeItem("encryptionKey");
    void restoreEnteSession(id, "bind").catch(() => undefined);
}
