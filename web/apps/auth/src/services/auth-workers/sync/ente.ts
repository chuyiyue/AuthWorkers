import { decryptMetadataJSON } from "ente-auth-wasm";
import { encryptMetadataJSON } from "ente-base/crypto";
import { HTTPError, publicRequestHeaders } from "ente-base/http";
import {
    authenticatorEntityDiff,
    authenticatorEntityDiffPage,
    getAuthenticatorKey,
} from "../../remote";
import {
    bindSyncSession,
    getProviders,
    getSourceDisplayName,
    getSyncEntries,
    recordSyncHistory,
    refreshEntries,
    replaceLiveEntries,
    saveSyncEntry,
    updateProviderSyncStatus,
} from "../vault/vault-session";
import { pageEnteDiff } from "./diff";
import {
    createSyncEngine,
    decode,
    enteCapabilities,
    type EnteMutation,
    type EnteRecord,
    type SyncExportRequest,
    type SyncResult,
} from "./engine";
import { EnteReadError } from "./failure";
import { syncHistoryFromResult, type SyncTrigger } from "./history";
import { decodeDiff, emptyPullCounts } from "./pull";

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
    const provider = () => getProviders().find(({ id }) => id === sourceId);
    let pullCounts: SyncResult["pullCounts"];
    let authenticatorKey: string | null = null;
    const request = {
        headers: { ...publicRequestHeaders(), "X-Auth-Token": session.token },
        signal,
    };
    const engine = createSyncEngine(
        {
            sourceId,
            checkSession,
            list: () => getSyncEntries(),
            save: saveSyncEntry,
            // Roye 2026-12-22 19:21: a scan (open, pull, syncNow) never writes
            // back, so `enteCapabilities` below keeps the scan at "pull only".
            // `mayWrite` is left undefined because the per-row veto it used to
            // carry would also veto the single-entry channel, which shares this
            // transport; the engine decides instead — `exportEntry` for one
            // explicitly selected KV entry, the scan for nobody.
            async writeEnte(action) {
                checkSession();
                const target = provider();
                if (!target || target.mode === "display")
                    throw new Error("Ente source cannot accept writes");
                if (!authenticatorKey)
                    throw new EnteReadError({ kind: "response" });
                const { path, method, body } = await prepareEnteWrite(
                    action,
                    authenticatorKey,
                );
                const response = await fetch(
                    new URL(path, "https://api.ente.com"),
                    {
                        method,
                        headers: {
                            ...request.headers,
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify(body),
                        signal,
                        credentials: "omit",
                        redirect: "error",
                        cache: "no-store",
                    },
                );
                if (!response.ok)
                    throw new EnteReadError({
                        kind: "http",
                        status: response.status,
                    });
                if (action.kind === "create") {
                    const created: unknown = await response.json();
                    const id =
                        typeof created === "object" &&
                        created !== null &&
                        "id" in created
                            ? created.id
                            : undefined;
                    const updatedAt =
                        typeof created === "object" &&
                        created !== null &&
                        "updatedAt" in created
                            ? created.updatedAt
                            : undefined;
                    if (
                        typeof id !== "string" ||
                        !Number.isSafeInteger(updatedAt)
                    )
                        throw new EnteReadError({ kind: "response" });
                    return {
                        id,
                        version: updatedAt as number,
                        uri: action.uri,
                    };
                }
                const diff = await authenticatorEntityDiff(
                    authenticatorKey,
                    request,
                );
                const ack = diff.entities.find(
                    ({ id }) => id === action.expected.id,
                );
                if (ack?.data !== action.uri)
                    throw new EnteReadError({ kind: "response" });
                return { id: ack.id, version: ack.updatedAt, uri: action.uri };
            },
            async readEnte(): Promise<EnteRecord[]> {
                await refreshEntries();
                checkSession();
                try {
                    const key = await getAuthenticatorKey(
                        session.masterKey,
                        request,
                    );
                    authenticatorKey = key;
                    if (key === null) {
                        pullCounts = emptyPullCounts();
                        return [];
                    }
                    const diff = await pageEnteDiff((sinceTime, limit) =>
                        authenticatorEntityDiffPage(request, {
                            sinceTime,
                            limit,
                        }),
                    );
                    checkSession();
                    const decoded = await decodeDiff(
                        diff,
                        async ({ encrypted }) => {
                            if (!encrypted?.header) return null;
                            const data = await decryptMetadataJSON(
                                {
                                    encryptedData: encrypted.encryptedData,
                                    decryptionHeader: encrypted.header,
                                },
                                key,
                            );
                            return typeof data === "string" ? data : null;
                        },
                    );
                    pullCounts = decoded.counts;
                    if (decoded.failures.length)
                        onReadError?.(decoded.failures);
                    if (!provider())
                        throw new Error("Ente source is disconnected");
                    // Roye 19:21 rule 2: a display-only source is shown, never
                    // stored. The list is memory (`replaceLiveEntries`), the
                    // engine is handed no rows at all, and a display row can
                    // therefore neither be counted as a KV row nor be sent.
                    if (provider()?.mode === "display") {
                        replaceLiveEntries(
                            sourceId,
                            decoded.live.flatMap((record) => {
                                const { otp, trashed } = decode(record);
                                if (trashed) return [];
                                return [
                                    {
                                        ...otp,
                                        id: record.id,
                                        sourceId,
                                        origin: "ente" as const,
                                        displayOnly: true,
                                        syncWithEnte: false,
                                        syncState: "local-only" as const,
                                        createdAt: Math.floor(
                                            record.version / 1000,
                                        ),
                                        updatedAt: Math.floor(
                                            record.version / 1000,
                                        ),
                                    },
                                ];
                            }),
                        );
                        return [];
                    }
                    return decoded.records;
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
        },
        // The capability flag, not an override: a scan reads Ente and writes
        // KV. `writeEnte` stays above so the single-entry channel can reuse the
        // transport, but the scan never reaches it.
        enteCapabilities,
    );
    let syncing: ReturnType<typeof engine.syncNow> | undefined;
    function track(
        run: () => ReturnType<typeof engine.syncNow>,
        trigger: SyncTrigger,
    ) {
        checkSession();
        const lastSyncAt = engine.getSyncStatus().lastSyncAt;
        updateProviderSyncStatus(sourceId, "running", lastSyncAt);
        const result = syncQueue.then(async () => {
            checkSession();
            pullCounts = undefined;
            const status = await run();
            checkSession();
            updateProviderSyncStatus(sourceId, status.state, status.lastSyncAt);
            const fullResult = { ...status, pullCounts };
            // Fire-and-forget: history recording is serialized in vault-session
            // and must never delay or fail the sync itself.
            void recordSyncHistory(
                syncHistoryFromResult({
                    sourceId,
                    sourceName: getSourceDisplayName(sourceId),
                    sourceType: "ente",
                    trigger,
                    result: fullResult,
                }),
            );
            return fullResult;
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
        syncNow: (trigger: SyncTrigger = "manual") =>
            (syncing ??= track(engine.syncNow, trigger).finally(() => {
                syncing = undefined;
            })),
        resolveConflict: (...args: Parameters<typeof engine.resolveConflict>) =>
            track(() => engine.resolveConflict(...args), "manual"),
        /**
         * The one door to Ente, and nobody opens it on their own: no mount, no
         * restore, no `syncNow`. A screen calls it after the user names one entry
         * and one target, and the engine re-checks both before it writes. It
         * goes through `syncQueue` so a single send is never interleaved with a
         * scan that is reading the same account.
         */
        exportEntry: (request: SyncExportRequest) => {
            checkSession();
            const run = syncQueue.then(() => {
                checkSession();
                return engine.exportEntry(request);
            });
            syncQueue = run.then(
                () => undefined,
                () => undefined,
            );
            return run;
        },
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
