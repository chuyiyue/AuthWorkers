import {
    APIError,
    authWorkersAPIBasePath,
} from "@/components/auth-workers/api";
import log from "ente-base/log";
import type {
    VaultEntry,
    VaultEntryInput,
    VaultMeta,
    VaultStatus,
} from "./types";

/**
 * Wire client for the vault routes. The paths and the envelope match the admin
 * client next door, because the Worker answers both from the same router:
 *
 *   { success: true, data: {...} } | { success: false, error: { code, message } }
 *
 * Two behaviours are deliberate:
 *
 * - A 409 from a write is surfaced as `VaultConflictError`, never retried. The
 *   Worker compares the row revision and refuses the write, and only the user
 *   can say whether the newer row should be kept.
 * - The admin password is passed in per call. It is never stored at module
 *   scope: the session module holds it, and it clears it on lock.
 */

interface APIEnvelope {
    success?: boolean;
    data?: unknown;
    error?: { code?: string; message?: string };
}

const request = async (path: string, init?: RequestInit): Promise<unknown> => {
    const headers = new Headers(init?.headers);
    headers.set("Accept", "application/json");
    if (init?.body) headers.set("Content-Type", "application/json");

    const res = await fetch(`${authWorkersAPIBasePath}${path}`, {
        credentials: "same-origin",
        cache: "no-store",
        ...init,
        headers,
    });

    let body: APIEnvelope | undefined;
    try {
        body = (await res.json()) as APIEnvelope;
    } catch {
        body = undefined;
    }

    if (!res.ok || body?.success === false) {
        throw new APIError(
            res.status,
            body?.error?.code ?? `HTTP_${res.status}`,
            body?.error?.message || res.statusText || "Request failed",
        );
    }

    return body?.data;
};

/** The `409` check every write has to make. */
export const isVaultConflictError = (e: unknown): boolean =>
    e instanceof APIError && e.status == 409;

const unlockBody = (password: string) => JSON.stringify({ password });

export const getVaultStatus = async (): Promise<VaultStatus> => {
    const data = await request("/vault/status");
    const status = data as Partial<VaultStatus> | undefined;
    return {
        initialized: !!status?.initialized,
        entryCount: status?.entryCount ?? 0,
        updatedAt: status?.updatedAt ?? null,
    };
};

export const getVaultMeta = async (): Promise<VaultMeta | undefined> => {
    try {
        return normalizeMeta(await request("/vault/meta"));
    } catch (e) {
        // A vault that has never been created has no metadata row yet; that is
        // not an error the caller should have to handle.
        if (e instanceof APIError && e.status == 404) return undefined;
        throw e;
    }
};

export const updateVaultMeta = async (
    meta: Partial<VaultMeta>,
    password: string,
): Promise<VaultMeta> => {
    const data = await request("/vault/meta", {
        method: "PATCH",
        body: JSON.stringify({
            ...meta,
            // The Worker re-derives the key from the password to write the
            // metadata, so a locked tab cannot rename an open vault.
            password,
        }),
    });
    return normalizeMeta(data);
};

/**
 * The Worker answers with the stored row; only these two fields are ever
 * rendered, and a row written by an older build may be missing them.
 */
const normalizeMeta = (data: unknown): VaultMeta => {
    const meta = data as Partial<VaultMeta> | undefined;
    return { name: meta?.name ?? "", note: meta?.note ?? "" };
};

/**
 * Creates the vault with the administrator password. The password is the only
 * input: the data key and its verifier are derived inside the Worker, and
 * nothing derived from them ever reaches this module.
 */
export const initializeVault = async (
    password: string,
): Promise<VaultStatus> => {
    const data = await request("/vault/init", {
        method: "POST",
        body: unlockBody(password),
    });
    const status = data as Partial<VaultStatus> | undefined;
    return {
        initialized: true,
        entryCount: status?.entryCount ?? 0,
        updatedAt: status?.updatedAt ?? null,
    };
};

export const unlockVault = async (password: string): Promise<void> => {
    await request("/vault/unlock", {
        method: "POST",
        body: unlockBody(password),
    });
};

export const listVaultEntries = async (
    password: string,
): Promise<VaultEntry[]> => {
    const data = await request("/vault/entries", {
        method: "POST",
        body: unlockBody(password),
        // POST because the ciphertext is read with the derived key that the
        // request body carries; nothing about it belongs in a URL or a cache.
    });
    const entries = (data as { entries?: VaultEntry[] } | undefined)?.entries;
    return Array.isArray(entries) ? entries : [];
};

export const createVaultEntry = async (
    input: VaultEntryInput,
    password: string,
): Promise<VaultEntry> => {
    const data = await request("/vault/entries", {
        method: "POST",
        body: JSON.stringify({ password, entry: input }),
    });
    return data as VaultEntry;
};

export const updateVaultEntry = async (
    id: string,
    input: VaultEntryInput,
    password: string,
): Promise<VaultEntry> => {
    const data = await request(`/vault/entries/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ password, entry: input }),
    });
    return data as VaultEntry;
};

export const deleteVaultEntry = async (
    id: string,
    password: string,
): Promise<void> => {
    await request(`/vault/entries/${encodeURIComponent(id)}`, {
        method: "DELETE",
        body: JSON.stringify({ password }),
    });
};

/**
 * Spends one HOTP counter. The Worker increments and persists the counter in
 * the same write that returns the new value, so a reload cannot show a code
 * that was already used.
 */
export const advanceHotpCounter = async (
    id: string,
    password: string,
): Promise<VaultEntry> => {
    const data = await request(
        `/vault/entries/${encodeURIComponent(id)}/counter`,
        { method: "POST", body: unlockBody(password) },
    );
    return data as VaultEntry;
};

/**
 * The soft unlock probe.
 *
 * A deployment may answer the status route while the entries still refuse the
 * request. When the entries can be read, this tab is already unlocked as far as
 * the Worker is concerned; when they are refused, the vault is locked and the
 * screen asks for the password. Only a refusal that means "not unlocked" is
 * reported as false: anything else is rethrown, so a real failure is not
 * mistaken for a lock.
 */
export const probeVaultUnlocked = async (): Promise<boolean> => {
    try {
        await listVaultEntries("");
        return true;
    } catch (e) {
        if (e instanceof APIError && [401, 403, 404, 409].includes(e.status))
            return false;
        throw e;
    }
};

/**
 * Reads the vault status for a session that has not unlocked yet. A Worker that
 * does not implement the vault routes at all (line A not merged) answers 404;
 * the caller treats that as "no vault" rather than an error, so the UI stays
 * usable on a deployment without the core.
 */
export const getVaultStatusIfAvailable = async (): Promise<
    VaultStatus | undefined
> => {
    try {
        return await getVaultStatus();
    } catch (e) {
        if (e instanceof APIError && e.status == 404) {
            log.debug(() => "Vault routes are not deployed on this Worker");
            return undefined;
        }
        throw e;
    }
};
