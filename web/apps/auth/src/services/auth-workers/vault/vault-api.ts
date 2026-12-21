import type {
    CipherBox,
    VaultBatch,
    VaultEnvelope,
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
): Promise<T> {
    const response = await fetch(`/api/v1/vault${path}`, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        ...(data && {
            headers: { "Content-Type": "application/json" },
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

export const vaultApi = {
    status: () => request<VaultStatus>("/status"),
    init: (envelope: VaultEnvelope) =>
        request<VaultStatus>("/init", "POST", { envelope }),
    get: () => request<VaultSnapshot>(""),
    updateMetadata: (patch: VaultMetadata) =>
        request<VaultMetadata>("/meta", "PATCH", patch),
    batch: (ids: string[]) =>
        request<VaultBatch>("/entries/batch", "POST", { ids }),
    create: (id: string, box: CipherBox) =>
        request<VaultMutation>("/entries", "POST", { id, ...box }),
    update: (id: string, box: CipherBox, baseRevision: number) =>
        request<VaultMutation>(`/entries/${encodeURIComponent(id)}`, "PUT", {
            ...box,
            baseRevision,
        }),
    remove: (id: string, baseRevision: number) =>
        request<{ vaultRevision: number }>(
            `/entries/${encodeURIComponent(id)}`,
            "DELETE",
            { baseRevision },
        ),
};
