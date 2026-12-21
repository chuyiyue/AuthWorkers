import { openXChaCha, sealXChaCha } from "ente-base/crypto/xchacha";
import type { CipherBox } from "./types";

export interface EnteBinding {
    token: string;
    masterKey: string;
    /** Optional deadline from the caller, in Unix milliseconds. */
    expiresAt?: number;
}

const aad = (vaultId: string, sourceId: string) =>
    JSON.stringify(["auth-workers:ente-session", vaultId, sourceId, 1]);

function checkedBinding(value: EnteBinding): EnteBinding {
    const { token, masterKey, expiresAt } = value;
    if (
        typeof token !== "string" ||
        !token ||
        token.length > 4096 ||
        /[\s\u0000-\u001f\u007f]/.test(token) ||
        typeof masterKey !== "string" ||
        !/^[A-Za-z0-9+/]{43}=$/.test(masterKey) ||
        (expiresAt !== undefined &&
            (!Number.isSafeInteger(expiresAt) || expiresAt <= 0))
    )
        throw new Error("Invalid Ente session");
    return { token, masterKey, expiresAt };
}

export async function encryptEnteBinding(
    binding: EnteBinding,
    vaultId: string,
    sourceId: string,
    key: Uint8Array,
) {
    const bytes = new TextEncoder().encode(
        JSON.stringify(checkedBinding(binding)),
    );
    try {
        return await sealXChaCha(bytes, aad(vaultId, sourceId), key);
    } finally {
        bytes.fill(0);
    }
}

export async function decryptEnteBinding(
    box: CipherBox,
    vaultId: string,
    sourceId: string,
    key: Uint8Array,
) {
    const bytes = await openXChaCha(box, aad(vaultId, sourceId), key);
    try {
        return checkedBinding(
            JSON.parse(
                new TextDecoder("utf-8", { fatal: true }).decode(bytes),
            ) as EnteBinding,
        );
    } finally {
        bytes.fill(0);
    }
}

/**
 * The prefix an earlier version used to keep a sealed binding in this browser.
 *
 * Nothing writes it any more. The binding belongs in KV under the vault key
 * (that is what `encryptEnteBinding` above is for): with sync switched off the
 * browser keeps no copy at all, and the source asks to be bound again after a
 * reload. The prefix is still named here so `device-storage.ts` can delete the
 * copies older versions left behind.
 */
export const retiredLocalPrefix = "auth-workers:ente-session:";
