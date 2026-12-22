import { updateSavedLocalUser } from "ente-accounts/services/accounts-db";
import { removeAuthToken } from "ente-base/token";
import type { SourceMode } from "./types";
import {
    getProviders,
    isUnlocked,
    restoreEnteSession,
    saveEnteProvider,
    saveEnteSession,
} from "./vault-session";

let bindingRequested = false;
let bindingMode: SourceMode = "display";
export const requestEnteBinding = (mode: SourceMode = "display") => {
    bindingRequested = true;
    bindingMode = mode;
};
export const isEnteBindingRequested = () => bindingRequested;

/**
 * Link the just-signed-in Ente account to the vault.
 *
 * The caller picks the mode before signing in, because the choice decides
 * whether this account's codes are copied into the vault at all. `display`
 * shows them straight from Ente and never writes a KV copy; `mirror` copies
 * them into this account's own KV partition on each sync.
 */
export async function bindVerifiedEnteAccount(
    accountId: number,
    email: string,
    token: string,
    masterKey: string,
) {
    if (!isUnlocked())
        throw new Error("Unlock the KV vault before linking Ente");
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
    await saveEnteProvider({
        id,
        displayName: email,
        disconnected: false,
        mode: existing?.mode ?? bindingMode,
    });
    await saveEnteSession(id, { token, masterKey });
    await removeAuthToken();
    updateSavedLocalUser({
        token: undefined,
        encryptedToken: undefined,
        pqEncryptedToken: undefined,
    });
    bindingRequested = false;
    sessionStorage.removeItem("encryptionKey");
    void restoreEnteSession(id).catch(() => undefined);
}
