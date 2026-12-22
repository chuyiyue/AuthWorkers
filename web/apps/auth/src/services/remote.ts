import { codeFromURIString, type Code } from "@/services/code";
import { decryptBox, decryptMetadataJSON } from "ente-auth-wasm";
import {
    authenticatedRequestHeaders,
    ensureOk,
    HTTPError,
} from "ente-base/http";
import log from "ente-base/log";
import { apiURL } from "ente-base/origins";
import { ensureString } from "ente-utils/ensure";
import { nullToUndefined } from "ente-utils/transform";
import { z } from "zod";
import { EnteReadError } from "./auth-workers/sync/failure";

export interface AuthCodesAndTimeOffset {
    codes: Code[];
    timeOffset?: number;
}

interface AuthenticatorReadOptions {
    headers: Record<string, string>;
    signal: AbortSignal;
}

const requestAuthenticator = async (
    path: string,
    options?: AuthenticatorReadOptions,
    query?: Record<string, number>,
) => {
    if (!options)
        return fetch(await apiURL(path, query), {
            headers: await authenticatedRequestHeaders(),
        });

    // A Workers Ente Auth binding always belongs to the official API.
    const url = new URL(path, "https://api.ente.com");
    for (const [name, value] of Object.entries(query ?? {}))
        url.searchParams.set(name, String(value));
    try {
        return await fetch(url, {
            headers: options.headers,
            signal: options.signal,
            cache: "no-store",
            redirect: "error",
            credentials: "omit",
            mode: "cors",
        });
    } catch (error) {
        options.signal.throwIfAborted();
        if (error instanceof TypeError)
            throw new EnteReadError({ kind: "network" });
        throw error;
    }
};

export const getAuthenticatorKey = async (
    masterKey: string,
    options?: AuthenticatorReadOptions,
) => {
    const remote = await getAuthenticatorEntityKey(options);
    if (!remote) return null;
    if (!options) return decryptAuthenticatorKey(remote, masterKey);
    try {
        return await decryptAuthenticatorKey(remote, masterKey);
    } catch {
        throw new EnteReadError({ kind: "decrypt" });
    }
};

export const getAuthCodesAndTimeOffset = async (
    authenticatorKey: string | null,
): Promise<AuthCodesAndTimeOffset> => {
    if (authenticatorKey === null) return { codes: [] };

    return authCodesFromEntities(
        await authenticatorEntityDiff(authenticatorKey),
    );
};

export const authCodesFromEntities = ({
    entities,
    timeOffset,
}: {
    entities: Pick<AuthenticatorEntity, "id" | "data">[];
    timeOffset: number | undefined;
}) => {
    const codes = entities
        .map((entity) => {
            try {
                return codeFromURIString(entity.id, ensureString(entity.data));
            } catch (e) {
                log.error(`Failed to parse codeID ${entity.id}`, e);
                return undefined;
            }
        })
        .filter((f) => f !== undefined)
        .filter((f) => !f.codeDisplay?.trashed)
        .sort((a, b) => {
            if (a.codeDisplay?.pinned && !b.codeDisplay?.pinned) return -1;
            if (!a.codeDisplay?.pinned && b.codeDisplay?.pinned) return 1;
            if (a.issuer && b.issuer) {
                return a.issuer.localeCompare(b.issuer);
            }
            if (a.issuer) {
                return -1;
            }
            if (b.issuer) {
                return 1;
            }
            return 0;
        });

    return { codes, timeOffset };
};

interface AuthenticatorEntity {
    id: string;
    data: unknown;
    updatedAt: number;
}

const RemoteAuthenticatorEntityChange = z.object({
    id: z.string(),
    encryptedData: z.string().nullable(),
    header: z.string().nullable(),
    isDeleted: z.boolean(),
    createdAt: z.number().nullable().optional(),
    updatedAt: z.number(),
});

export const AuthenticatorEntityDiffResponse = z.object({
    diff: z.array(RemoteAuthenticatorEntityChange),
    timestamp: z.number().nullish().transform(nullToUndefined),
});

export const authenticatorEntityDiffBatchSize = 2500;

interface AuthenticatorEntityDiffResult {
    entities: AuthenticatorEntity[];
    timeOffset: number | undefined;
    failedCount: number;
    deletedCount: number;
    tombstones: { id: string; updatedAt: number }[];
}

/**
 * One page of the diff, for callers that own the cursor loop.
 *
 * The blocking variant below walks every page before returning; a caller that
 * needs the whole account plus a per-page count (the vault sync) pages itself
 * through this instead.
 */
export interface AuthenticatorEntityDiffPage {
    diff: z.infer<typeof RemoteAuthenticatorEntityChange>[];
    timestamp: number | undefined;
}

export const authenticatorEntityDiffPage = async (
    options: AuthenticatorReadOptions,
    cursor: { sinceTime: number; limit: number },
): Promise<AuthenticatorEntityDiffPage> => {
    const res = await requestAuthenticator(
        "/authenticator/entity/diff",
        options,
        cursor,
    );
    if (!res.ok) throw new HTTPError(res);
    const { diff, timestamp } = AuthenticatorEntityDiffResponse.parse(
        await res.json(),
    );
    return { diff, timestamp };
};

export const authenticatorEntityDiff = async (
    authenticatorKey: string,
    options?: AuthenticatorReadOptions,
): Promise<AuthenticatorEntityDiffResult> => {
    const decrypt = (encryptedData: string, decryptionHeader: string) =>
        decryptMetadataJSON(
            { encryptedData, decryptionHeader },
            authenticatorKey,
        );

    const encryptedEntities = new Map<
        string,
        {
            id: string;
            encryptedData: string | null;
            header: string | null;
            updatedAt: number;
        }
    >();
    const deletedIDs = new Map<string, number>();
    let sinceTime = 0;
    let limit = authenticatorEntityDiffBatchSize;

    let timeOffset: number | undefined = undefined;

    while (true) {
        const res = await requestAuthenticator(
            "/authenticator/entity/diff",
            options,
            { sinceTime, limit },
        );
        if (options) {
            if (!res.ok) throw new HTTPError(res);
        } else {
            ensureOk(res);
        }

        const { diff, timestamp } = AuthenticatorEntityDiffResponse.parse(
            await res.json(),
        );

        if (timestamp) {
            // The remote timestamp is in epoch microseconds, while Date.now
            // and timeOffset are in epoch milliseconds.
            timeOffset = Math.floor(timestamp / 1e3) - Date.now();
        }

        if (diff.length == 0) break;

        const previousSinceTime = sinceTime;
        for (const change of diff) {
            sinceTime = Math.max(sinceTime, change.updatedAt);
            if (change.isDeleted) {
                encryptedEntities.delete(change.id);
                deletedIDs.set(change.id, change.updatedAt);
            } else {
                deletedIDs.delete(change.id);
                encryptedEntities.set(change.id, {
                    id: change.id,
                    encryptedData: change.encryptedData,
                    header: change.header,
                    updatedAt: change.updatedAt,
                });
            }
        }
        // A short page is the last page with rows, so the next read only needs
        // to confirm the tail: ask for exactly that many rows. The cursor never
        // moves backwards, which is what the guard below enforces.
        if (diff.length < limit) limit = diff.length;
        if (sinceTime <= previousSinceTime)
            throw new Error("Auth sync cursor did not advance");
    }

    const decryptEntity = async ({
        id,
        encryptedData,
        header,
        updatedAt,
    }: {
        id: string;
        encryptedData: string | null;
        header: string | null;
        updatedAt: number;
    }) => {
        if (encryptedData == null || header == null)
            throw new Error("Missing encrypted Auth entity data");
        return { id, updatedAt, data: await decrypt(encryptedData, header) };
    };
    const pending = [...encryptedEntities.values()].map(decryptEntity);
    let entities: AuthenticatorEntity[];
    let failedCount = 0;
    if (options) {
        entities = [];
        for (const result of await Promise.allSettled(pending)) {
            if (result.status === "fulfilled") entities.push(result.value);
            else failedCount++;
        }
    } else {
        entities = await Promise.all(pending);
    }

    return {
        entities,
        timeOffset,
        failedCount,
        deletedCount: deletedIDs.size,
        tombstones: [...deletedIDs].map(([id, updatedAt]) => ({
            id,
            updatedAt,
        })),
    };
};

export const AuthenticatorEntityKey = z.object({
    encryptedKey: z.string(),
    header: z.string(),
});

export type AuthenticatorEntityKey = z.infer<typeof AuthenticatorEntityKey>;

export const getAuthenticatorEntityKey = async (
    options?: AuthenticatorReadOptions,
): Promise<AuthenticatorEntityKey | undefined> => {
    const res = await requestAuthenticator("/authenticator/key", options);
    if (!res.ok) {
        if (res.status == 404) return undefined;
        throw new HTTPError(res);
    }
    return AuthenticatorEntityKey.parse(await res.json());
};

export const decryptAuthenticatorKey = async (
    remote: AuthenticatorEntityKey,
    masterKey: string,
) =>
    ensureString(
        await decryptBox(
            {
                encryptedData: remote.encryptedKey,
                // Remote calls this field the header, but it really is the nonce.
                nonce: remote.header,
            },
            masterKey,
        ),
    );
