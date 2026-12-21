import { isHTTP401Error, publicRequestHeaders } from "ente-base/http";
import { ensureString } from "ente-utils/ensure";
import { codeFromURIString } from "../code";
import { authenticatorEntityDiff, getAuthenticatorKey } from "../remote";
import type { EnteReadonlyStatus, ReadonlyEntryView } from "./contract";
import { EnteReadError } from "./sync/failure";

export const disconnectedEnteStatus: EnteReadonlyStatus = {
    state: "disconnected",
    sourceLabel: "Ente Cloud（只读）",
    syncedCount: 0,
    failedCount: 0,
    deletedCount: 0,
    lastSyncAt: null,
};

interface EnteReadonlySnapshot {
    status: EnteReadonlyStatus;
    entries: ReadonlyEntryView[];
    trashedCount: number;
}

/** Call with an in-memory session after upstream sign-in and second-factor verification. */
export const syncEnteReadonly = async (
    session: { token: string; masterKey: string },
    options: {
        signal: AbortSignal;
        lastSyncAt?: number | null;
        onStatus?: (status: EnteReadonlyStatus) => void;
    },
): Promise<EnteReadonlySnapshot> => {
    const { signal, onStatus } = options;
    const base = {
        ...disconnectedEnteStatus,
        lastSyncAt: options.lastSyncAt ?? null,
    };
    const entries: ReadonlyEntryView[] = [];
    let trashedCount = 0;
    signal.throwIfAborted();
    onStatus?.({ ...base, state: "authenticating" });

    try {
        const request = {
            headers: {
                ...publicRequestHeaders(),
                "X-Auth-Token": session.token,
            },
            signal,
        };
        const key = await getAuthenticatorKey(session.masterKey, request);
        signal.throwIfAborted();
        onStatus?.({ ...base, state: "syncing" });
        const diff =
            key === null
                ? undefined
                : await authenticatorEntityDiff(key, request);
        signal.throwIfAborted();
        let failedCount = diff?.failedCount ?? 0;
        for (const entity of diff?.entities ?? []) {
            try {
                const code = codeFromURIString(
                    entity.id,
                    ensureString(entity.data),
                    true,
                );
                if (code.codeDisplay?.trashed) {
                    trashedCount++;
                    continue;
                }
                entries.push({
                    id: code.id,
                    issuer: code.issuer,
                    account: code.account ?? "",
                    type: code.type,
                    pinned: code.codeDisplay?.pinned ?? false,
                    tags: code.codeDisplay?.tags ?? [],
                    readonly: true,
                });
            } catch {
                failedCount++;
            }
        }
        return {
            entries,
            trashedCount,
            status: {
                ...base,
                state: "ready",
                syncedCount: entries.length,
                failedCount,
                deletedCount: diff?.deletedCount ?? 0,
                lastSyncAt: Date.now(),
            },
        };
    } catch (error) {
        signal.throwIfAborted();
        const expired = isHTTP401Error(error);
        return {
            entries: [],
            trashedCount: 0,
            status: {
                ...base,
                state: expired ? "session-expired" : "error",
                errorMessage: expired
                    ? "Ente 会话已过期，请重新登录。"
                    : error instanceof EnteReadError &&
                        error.failure.kind === "network"
                      ? "无法连接 Ente Auth，请检查网络或跨域设置（CORS）"
                      : "Ente 同步失败，请重试。",
            },
        };
    }
};
