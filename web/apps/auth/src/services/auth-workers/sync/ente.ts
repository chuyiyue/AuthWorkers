import { encryptMetadataJSON } from "ente-base/crypto";
import { HTTPError, publicRequestHeaders } from "ente-base/http";
import { ensureString } from "ente-utils/ensure";
import { authenticatorEntityDiff, getAuthenticatorKey } from "../../remote";
import {
    bindSyncSession,
    getProviders,
    getSyncEntries,
    refreshEntries,
    saveSyncEntry,
    updateProviderSyncStatus,
} from "../vault/vault-session";
import { EnteReadError } from "./failure";
import { createSyncEngine, type EnteMutation, type EnteRecord } from "./engine";

// All accounts share the unlocked vault's refresh and mutation session.
let syncQueue = Promise.resolve();

export interface VerifiedEnteSession {
    token: string;
    masterKey: string;
}

/** Pass the existing Ente session after upstream sign-in and second-factor verification. */
export function createVaultEnteSync(
    session: VerifiedEnteSession,
    signal: AbortSignal,
    sourceId: string,
    onReadError?: (error: unknown) => void,
) {
    const assertVault = bindSyncSession();
    if (
        !getProviders().some(
            ({ id, type }) => id === sourceId && type === "ente",
        )
    )
        throw new Error("Unknown Ente source");
    const checkSession = () => {
        signal.throwIfAborted();
        assertVault();
    };
    const engine = createSyncEngine({
        sourceId,
        checkSession,
        list: getSyncEntries,
        save: saveSyncEntry,
        async readEnte(): Promise<EnteRecord[]> {
            await refreshEntries();
            checkSession();
            const request = {
                headers: {
                    ...publicRequestHeaders(),
                    "X-Auth-Token": session.token,
                },
                signal,
            };
            try {
                const key = await getAuthenticatorKey(
                    session.masterKey,
                    request,
                );
                if (key === null) return [];
                const diff = await authenticatorEntityDiff(key, request);
                if (diff.failedCount)
                    throw new EnteReadError({ kind: "decrypt" });
                return [
                    ...diff.entities.map(({ id, updatedAt, data }) => ({
                        id,
                        version: updatedAt,
                        uri: ensureString(data),
                    })),
                    ...diff.tombstones.map(({ id, updatedAt }) => ({
                        id,
                        version: updatedAt,
                        deleted: true as const,
                    })),
                ];
            } catch (error) {
                onReadError?.(error);
                signal.throwIfAborted();
                if (error instanceof EnteReadError) throw error;
                if (error instanceof HTTPError)
                    throw new EnteReadError({
                        kind: "http",
                        status: error.res.status,
                    });
                throw new EnteReadError({ kind: "response" });
            }
        },
    });
    let syncing: ReturnType<typeof engine.syncNow> | undefined;
    function track(run: () => ReturnType<typeof engine.syncNow>) {
        checkSession();
        const lastSyncAt = engine.getSyncStatus().lastSyncAt;
        updateProviderSyncStatus(sourceId, "running", lastSyncAt);
        const result = syncQueue.then(async () => {
            checkSession();
            const status = await run();
            checkSession();
            updateProviderSyncStatus(sourceId, status.state, status.lastSyncAt);
            return status;
        });
        syncQueue = result.then(
            () => undefined,
            () => undefined,
        );
        return result.catch((error: unknown) => {
            assertVault();
            updateProviderSyncStatus(sourceId, "error", lastSyncAt);
            throw error;
        });
    }
    return {
        getSyncStatus: engine.getSyncStatus,
        syncNow: () =>
            (syncing ??= track(engine.syncNow).finally(() => {
                syncing = undefined;
            })),
        resolveConflict: (...args: Parameters<typeof engine.resolveConflict>) =>
            track(() => engine.resolveConflict(...args)),
    };
}

/** Prepare upstream POST/PUT payloads for a future verified write transport. */
export async function prepareEnteWrite(
    action: EnteMutation,
    authenticatorKey: string,
) {
    const { encryptedData, decryptionHeader } = await encryptMetadataJSON(
        action.uri,
        authenticatorKey,
    );
    return {
        method: action.kind === "create" ? "POST" : "PUT",
        path: "/authenticator/entity",
        body: {
            ...(action.kind === "create" ? {} : { id: action.expected.id }),
            encryptedData,
            header: decryptionHeader,
        },
    } as const;
}
