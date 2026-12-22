import type {
    CipherBox,
    EnteProvider,
    VaultBatch,
    VaultEnvelope,
    VaultKeyHandover,
    VaultMetadata,
    VaultMutation,
    VaultSnapshot,
    VaultStatus,
} from "./types";

export class VaultApiError extends Error {
    constructor(
        message: string,
        readonly code: string,
        readonly status: number,
        readonly revision?: number,
    ) {
        super(message);
        this.name = "VaultApiError";
    }
}

async function request<T>(
    path: string,
    method = "GET",
    data?: object,
    headers?: Record<string, string>,
): Promise<T> {
    // A relative path, not an absolute one: on a static export served from a
    // sub-directory the app still talks to the same origin, and this is the
    // shape the Worker routes and the test stubs already expect.
    const response = await fetch(`api/v1/vault${path}`, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        ...(data && {
            headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify(data),
        }),
    });
    let body;
    try {
        body = (await response.json()) as
            | { success: true; data: T }
            | {
                  success: false;
                  error: { code: string; message: string; revision?: number };
              };
    } catch {
        throw new VaultApiError(
            "Invalid vault API response",
            "INVALID_RESPONSE",
            response.status,
        );
    }
    if (response.ok && body.success) return body.data;
    const error = body.success ? undefined : body.error;
    throw new VaultApiError(
        error?.message ?? "Vault request failed",
        error?.code ?? "VAULT_REQUEST_FAILED",
        response.status,
        error?.revision,
    );
}

const scoped = (path: string, sourceId?: string) =>
    !sourceId || sourceId === "kv"
        ? path
        : `${path}?sourceId=${encodeURIComponent(sourceId)}`;

const sessionPath = (id: string) =>
    `/sources/${encodeURIComponent(id)}/session`;

export const vaultApi = {
    getEnteSession: (id: string) =>
        request<{ enabled: boolean; box: CipherBox | null }>(sessionPath(id)),
    putEnteSession: (
        id: string,
        value: (CipherBox & { enabled?: true }) | { enabled: boolean },
    ) => request<object>(sessionPath(id), "PUT", value),
    deleteEnteSession: (id: string) =>
        request<object>(sessionPath(id), "DELETE"),
    status: () => request<VaultStatus>("/status"),
    /** Deletes every vault key after an explicit user confirmation. */
    reset: () =>
        request<{ removed: number }>("/reset", "POST", { confirm: true }),
    /**
     * The master key for this signed-in tab.
     *
     * This is the whole unlock now: no vault password, no PIN, no lock policy.
     * The session cookie is the proof and the Worker answers with the key, which
     * the tab keeps in memory and never writes anywhere.
     */
    key: () => request<VaultKeyHandover>("/key"),
    /**
     * Files a vault under the account sign-in.
     *
     * A new vault sends its key and its envelope; a migration sends the key it
     * just unwrapped with the old vault password plus the replacement envelope.
     * The Worker decides which one it is from what it already holds, so a
     * retried call cannot create a second vault.
     */
    putKey: (payload: {
        key: string;
        vaultId: string;
        envelope: VaultEnvelope;
        wrap: { ciphertext: string; nonce: string };
    }) => request<{ vaultId: string; migrated: true }>("/key", "POST", payload),
    get: (sourceId?: string) => request<VaultSnapshot>(scoped("", sourceId)),
    saveProvider: ({
        id,
        displayName,
        note,
        icon,
        mode,
    }: Omit<EnteProvider, "type">) =>
        request<EnteProvider>("/sources", "PATCH", {
            id,
            displayName,
            note,
            icon,
            mode,
        }),
    updateMetadata: (patch: VaultMetadata) =>
        request<VaultMetadata>("/meta", "PATCH", patch),
    getSettings: () =>
        request<{ box: CipherBox | null; revision: number }>("/settings"),
    putSettings: (box: CipherBox, baseRevision: number) =>
        request<{ revision: number }>("/settings", "PUT", {
            ...box,
            baseRevision,
        }),
    getSyncHistory: () =>
        request<{ box: CipherBox | null; revision: number }>("/sync-history"),
    putSyncHistory: (box: CipherBox, baseRevision: number) =>
        request<{ revision: number }>("/sync-history", "PUT", {
            ...box,
            baseRevision,
        }),
    batch: (ids: string[], sourceId?: string) =>
        request<VaultBatch>(scoped("/entries/batch", sourceId), "POST", {
            ids,
        }),
    create: (id: string, box: CipherBox, sourceId?: string) =>
        request<VaultMutation>(scoped("/entries", sourceId), "POST", {
            id,
            ...box,
        }),
    update: (
        id: string,
        box: CipherBox,
        baseRevision: number,
        sourceId?: string,
    ) =>
        request<VaultMutation>(
            scoped(`/entries/${encodeURIComponent(id)}`, sourceId),
            "PUT",
            { ...box, baseRevision },
        ),
    remove: (id: string, baseRevision: number, sourceId?: string) =>
        request<{ vaultRevision: number }>(
            scoped(`/entries/${encodeURIComponent(id)}`, sourceId),
            "DELETE",
            { baseRevision },
        ),
};
