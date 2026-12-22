import { isHTTP401Error } from "ente-base/http";
import { createVaultEnteSync } from "../sync/ente";
import { readEnteAccount } from "../sync/ente-read";
import {
    syncHistoryFromRestoration,
    type SyncHistoryRecordInput,
    type SyncTrigger,
} from "../sync/history";
import {
    decryptEnteBinding,
    encryptEnteBinding,
    type EnteBinding,
} from "./ente-session-storage";
import { vaultApi } from "./vault-api";

export const enteSessionSync = { verifiedAgainstEnte: false } as const;

export interface EnteRestoration {
    status: "restored" | "expired" | "revoked" | "never-bound" | "error";
    syncEnabled?: boolean;
    failure?: "decrypt" | "vault";
    message?: string;
    syncResult?: Awaited<
        ReturnType<ReturnType<typeof createVaultEnteSync>["syncNow"]>
    >;
}

export interface EnteSessionStoreOptions {
    getSourceName?: (sourceId: string) => string;
    recordHistory?: (entry: SyncHistoryRecordInput) => void;
}

export function createEnteSessionStore(
    vaultId: string,
    key: Uint8Array,
    check: (sourceId: string) => void,
    signal: AbortSignal,
    options?: EnteSessionStoreOptions,
) {
    const states = new Map<string, EnteRestoration>();
    const engines = new Map<
        string,
        {
            abort: AbortController;
            engine: ReturnType<typeof createVaultEnteSync>;
        }
    >();
    let queue = Promise.resolve();

    function serialize<T>(sourceId: string, run: () => Promise<T>) {
        const result = queue.then(() => {
            check(sourceId);
            return run();
        });
        queue = result.then(
            () => undefined,
            () => undefined,
        );
        return result;
    }

    function stop(sourceId: string) {
        engines.get(sourceId)?.abort.abort();
        engines.delete(sourceId);
    }

    async function restore(
        sourceId: string,
        trigger: SyncTrigger,
    ): Promise<EnteRestoration> {
        const state = await vaultApi.getEnteSession(sourceId);
        check(sourceId);
        stop(sourceId);
        // No browser copy to fall back on: when the account has the session
        // switched off, that is a real answer, not a hint to look elsewhere.
        const box = state.enabled ? state.box : null;
        const syncEnabled = state.enabled;
        if (!box) return { status: "never-bound", syncEnabled };
        let binding: EnteBinding;
        try {
            binding = await decryptEnteBinding(box, vaultId, sourceId, key);
        } catch {
            check(sourceId);
            return { status: "error", syncEnabled, failure: "decrypt" };
        }
        check(sourceId);
        if (binding.expiresAt !== undefined && binding.expiresAt <= Date.now())
            return {
                status: "expired",
                message: "Ente Auth 会话已过期，请重新绑定",
                syncEnabled,
            };

        const abort = new AbortController();
        const combined = AbortSignal.any([signal, abort.signal]);
        let revoked = false;
        let inRestore = true;
        const engine = createVaultEnteSync(
            binding,
            combined,
            sourceId,
            (error) => {
                if (combined.aborted || !isHTTP401Error(error)) return;
                revoked = true;
                stop(sourceId);
                states.set(sourceId, { status: "revoked", syncEnabled });
                if (!inRestore) {
                    recordRestoreFailure(sourceId, "manual", {
                        status: "revoked",
                        syncEnabled,
                    });
                }
            },
        );
        engines.set(sourceId, { abort, engine });
        const syncResult = await engine
            .syncNow(trigger)
            .catch((error: unknown) => {
                if (!revoked) throw error;
                return undefined;
            })
            .finally(() => {
                inRestore = false;
            });
        const restored = states.get(sourceId);
        if (restored) return restored;
        return { status: "restored", syncEnabled, syncResult };
    }

    const recordRestoreFailure = (
        sourceId: string,
        trigger: SyncTrigger,
        result: EnteRestoration,
    ) => {
        if (
            !options?.recordHistory ||
            result.status === "restored" ||
            result.status === "never-bound"
        )
            return;
        options.recordHistory(
            syncHistoryFromRestoration({
                sourceId,
                sourceName: options.getSourceName?.(sourceId) ?? sourceId,
                trigger,
                status: result.status,
                failure: result.failure,
            }),
        );
    };

    return {
        restore: (id: string, trigger: SyncTrigger = "open") =>
            serialize(id, async () => {
                let result: EnteRestoration;
                try {
                    result = await restore(id, trigger);
                } catch {
                    check(id);
                    result = { status: "error", failure: "vault" };
                }
                states.set(id, result);
                recordRestoreFailure(id, trigger, result);
                return result;
            }),
        readHealth: async (id: string) => {
            const verify = () => {
                signal.throwIfAborted();
                check(id);
            };
            verify();
            const { box, enabled } = await vaultApi.getEnteSession(id);
            verify();
            if (!enabled || !box) return "unbound" as const;
            const binding = await decryptEnteBinding(box, vaultId, id, key);
            verify();
            if (
                binding.expiresAt !== undefined &&
                binding.expiresAt <= Date.now()
            )
                return "expired" as const;
            return readEnteAccount(binding, signal, verify);
        },
        state: (id: string) => states.get(id),
        engine: (id: string) => engines.get(id)?.engine,
        save: (id: string, binding: EnteBinding) =>
            serialize(id, async () => {
                const { enabled } = await vaultApi.getEnteSession(id);
                check(id);
                // With sync off the session stays on this account's screen
                // only: there is nowhere else to keep it, and a browser copy
                // would be a second store to forget about.
                if (!enabled) return false;
                const box = await encryptEnteBinding(binding, vaultId, id, key);
                check(id);
                await vaultApi.putEnteSession(id, box);
                check(id);
                stop(id);
                states.delete(id);
                return true;
            }),
        setEnabled: (id: string, enabled: boolean) =>
            serialize(id, async () => {
                const current = await vaultApi.getEnteSession(id);
                check(id);
                if (current.enabled === enabled) return;
                if (enabled && current.box)
                    await vaultApi.putEnteSession(id, {
                        enabled: true,
                        ...current.box,
                    });
                else await vaultApi.putEnteSession(id, { enabled });
                check(id);
                const state = states.get(id);
                if (state) states.set(id, { ...state, syncEnabled: enabled });
            }),
        remove: (id: string) =>
            serialize(id, async () => {
                stop(id);
                states.delete(id);
                await vaultApi.deleteEnteSession(id);
            }),
    };
}
