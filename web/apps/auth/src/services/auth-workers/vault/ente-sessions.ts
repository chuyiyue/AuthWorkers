import { isHTTP401Error } from "ente-base/http";
import { createVaultEnteSync } from "../sync/ente";
import {
    decryptEnteBinding,
    encryptEnteBinding,
    readLocalEnteBox,
    writeLocalEnteBox,
    type EnteBinding,
} from "./ente-session-storage";
import { vaultApi } from "./vault-api";

export const enteSessionSync = { verifiedAgainstEnte: false } as const;

export interface EnteRestoration {
    status: "restored" | "expired" | "revoked" | "never-bound" | "error";
    syncEnabled?: boolean;
    message?: string;
    syncResult?: Awaited<
        ReturnType<ReturnType<typeof createVaultEnteSync>["syncNow"]>
    >;
}

export function createEnteSessionStore(
    vaultId: string,
    key: Uint8Array,
    check: (sourceId: string) => void,
    signal: AbortSignal,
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

    async function restore(sourceId: string): Promise<EnteRestoration> {
        const state = await vaultApi.getEnteSession(sourceId);
        check(sourceId);
        stop(sourceId);
        const box = state.enabled
            ? state.box
            : readLocalEnteBox(vaultId, sourceId);
        const syncEnabled = state.enabled;
        if (!box) return { status: "never-bound", syncEnabled };
        const binding = await decryptEnteBinding(box, vaultId, sourceId, key);
        check(sourceId);
        if (binding.expiresAt !== undefined && binding.expiresAt <= Date.now())
            return {
                status: "expired",
                syncEnabled,
                message: "Ente 会话已过期，请重新绑定。",
            };

        const abort = new AbortController();
        const combined = AbortSignal.any([signal, abort.signal]);
        let revoked = false;
        const engine = createVaultEnteSync(
            binding,
            combined,
            sourceId,
            (error) => {
                if (combined.aborted || !isHTTP401Error(error)) return;
                revoked = true;
                stop(sourceId);
                states.set(sourceId, {
                    status: "revoked",
                    syncEnabled,
                    message: "Ente 已拒绝此会话，请重新绑定。",
                });
            },
        );
        engines.set(sourceId, { abort, engine });
        const syncResult = await engine.syncNow().catch((error: unknown) => {
            if (!revoked) throw error;
            return undefined;
        });
        check(sourceId);
        if (revoked) return states.get(sourceId)!;
        if (!syncResult || syncResult.state === "error")
            return {
                status: "error",
                syncEnabled,
                message: "无法恢复 Ente 会话，请重试。",
                syncResult,
            };
        return { status: "restored", syncEnabled, syncResult };
    }

    return {
        restore: (id: string) =>
            serialize(id, async () => {
                let result: EnteRestoration;
                try {
                    result = await restore(id);
                } catch {
                    check(id);
                    result = {
                        status: "error",
                        message: "无法恢复 Ente 会话，请重试。",
                    };
                }
                states.set(id, result);
                return result;
            }),
        state: (id: string) => states.get(id),
        engine: (id: string) => engines.get(id)?.engine,
        save: (id: string, binding: EnteBinding) =>
            serialize(id, async () => {
                const { enabled } = await vaultApi.getEnteSession(id);
                check(id);
                const box = await encryptEnteBinding(binding, vaultId, id, key);
                check(id);
                if (enabled) await vaultApi.putEnteSession(id, box);
                else writeLocalEnteBox(vaultId, id, box);
                check(id);
                stop(id);
                states.delete(id);
            }),
        setEnabled: (id: string, enabled: boolean) =>
            serialize(id, async () => {
                const current = await vaultApi.getEnteSession(id);
                check(id);
                if (current.enabled === enabled) return;
                if (enabled) {
                    const local = readLocalEnteBox(vaultId, id);
                    if (local)
                        await vaultApi.putEnteSession(id, {
                            enabled: true,
                            ...local,
                        });
                    else await vaultApi.putEnteSession(id, { enabled: true });
                    check(id);
                    writeLocalEnteBox(vaultId, id, null);
                } else {
                    writeLocalEnteBox(vaultId, id, current.box);
                    await vaultApi.putEnteSession(id, { enabled: false });
                    check(id);
                }
                const state = states.get(id);
                if (state) states.set(id, { ...state, syncEnabled: enabled });
            }),
        remove: (id: string) =>
            serialize(id, async () => {
                stop(id);
                states.delete(id);
                await vaultApi.deleteEnteSession(id);
                writeLocalEnteBox(vaultId, id, null);
            }),
    };
}
