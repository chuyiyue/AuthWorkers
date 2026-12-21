import type {
    CipherBox,
    EnteProvider,
    VaultBatch,
    VaultEnvelope,
    VaultKeepState,
    VaultLockPolicy,
    VaultMetadata,
    VaultMutation,
    VaultPinBox,
    VaultPinStatus,
    VaultPinWriteResult,
    VaultRuntimeState,
    VaultSnapshot,
    VaultStatus,
    VaultUnlockContext,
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
    init: (envelope: VaultEnvelope) =>
        request<VaultStatus>("/init", "POST", { envelope }),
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
    /**
     * Saves a re-wrapped envelope. `baseVaultId` is the id the client read, so
     * a rewrap that raced another one is refused instead of overwriting it.
     */
    replaceEnvelope: (envelope: VaultEnvelope, baseVaultId: string) =>
        request<{ vaultId: string }>("/envelope", "PATCH", {
            envelope,
            baseVaultId,
        }),
    /**
     * Lock timing, kept in KV so it follows the account. GET answers the
     * policy; PATCH replaces it and returns the stored value.
     */
    lockPolicy: () => request<{ policy: VaultLockPolicy }>("/lock-policy"),
    saveLockPolicy: (policy: VaultLockPolicy) =>
        request<{ policy: VaultLockPolicy }>("/lock-policy", "PATCH", {
            policy,
        }),
    /**
     * What this browser is told while the vault is locked and it has no
     * account key: whether a PIN exists for this browser and where the
     * attempt budget stands. No ciphertext.
     */
    securityState: (device: string) =>
        request<{
            pin: Omit<VaultPinStatus, "device"> & {
                configured: boolean;
                /** The name of this browser's record, so it can be replaced or
                 * deleted; it is a tag of the PIN, useless without it. */
                pinName?: string;
            };
            runtime: VaultRuntimeState;
        }>(
            `/security?device=${encodeURIComponent(device)}`,
        ),
    /**
     * Asks whether a name leads anywhere, before the master password is turned
     * into one. It is the pre-check that lets the unlock screen say "this
     * password does not match the vault" instead of a network error.
     *
     * The name is an HMAC under the account key, so a caller holding it already
     * holds the password; the answer is a boolean and nothing else.
     */
    knownDevice: (device: string) =>
        request<{ known: boolean }>(
            `/unlock?device=${encodeURIComponent(device)}`,
        ),
    /**
     * Files this browser. The administrator session is the proof: the Worker
     * checks the cookie before the route runs, and the header below only marks
     * the body as a registration. It is not, and must not be treated as, an
     * authorization.
     */
    registerDevice: (identity: {
        device: string;
        marker: string;
        torig: CipherBox;
    }) =>
        request<{ device: unknown; runtime: VaultRuntimeState }>(
            "/unlock",
            "POST",
            { account: identity.device, ...identity },
            { "x-auth-workers-session": "admin" },
        ),
    /**
     * Reads a PIN record by its tag. The record's `gen` is rotated on every
     * call, so one record is one guess: the next guess needs the next answer.
     */
    readPin: (device: string, tag: string) =>
        request<VaultPinBox>("/pin", "POST", { device, tag }),
    /**
     * Writes the PIN record. The write files the record and touches nothing
     * else: the attempt budgets that stop a guesser are only cleared by a
     * correct PIN read or by the master password, never by a write.
     */
    writePin: (
        device: string,
        name: string,
        torig: { ciphertext: string; nonce: string },
        kdf: { salt: string; iterations: number },
        box: VaultPinBox,
    ) =>
        request<VaultPinWriteResult>("/pin", "PUT", {
            device,
            name,
            torig,
            kdf,
            pin: box,
        }),
    /** Turns PIN unlock off for this browser. */
    deletePin: (device: string, name: string) =>
        request<{ configured: false }>("/pin", "DELETE", { device, name }),
    /**
     * Everything a locked browser needs after proving the account password in
     * the session endpoint: the envelope, the PIN box and the runtime state.
     */
    unlockContext: (device: string, account: string) =>
        request<VaultUnlockContext>("/unlock", "POST", { device, account }),
    /**
     * Records that this browser unlocked, or locked by hand. The Worker stores
     * `masterOnly` and derives `lockAt` from the policy, so the deadline is not
     * something a tab can forget or extend.
     */
    setUnlockState: (device: string, state: Partial<VaultKeepState>) =>
        request<VaultRuntimeState>("/unlock", "PUT", { device, ...state }),
    /**
     * Proactive lock: KV marks this browser `masterOnly`, so the PIN is refused
     * until the master password has been used again — even after a reload.
     */
    lockNow: (device: string) =>
        request<VaultRuntimeState>("/unlock", "PUT", {
            device,
            unlocked: false,
            masterOnly: true,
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
