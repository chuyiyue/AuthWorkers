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

const localPrefix = "auth-workers:ente-session:";
const localKey = (vaultId: string, sourceId: string) =>
    `${localPrefix}${vaultId}:${sourceId}`;

export function readLocalEnteBox(vaultId: string, sourceId: string) {
    const raw = localStorage.getItem(localKey(vaultId, sourceId));
    return raw === null ? null : (JSON.parse(raw) as CipherBox);
}

export function writeLocalEnteBox(
    vaultId: string,
    sourceId: string,
    box: CipherBox | null,
) {
    const key = localKey(vaultId, sourceId);
    if (box) localStorage.setItem(key, JSON.stringify(box));
    else localStorage.removeItem(key);
}

/** Sign-out: drop every session box this browser cached. */
export function clearLocalEnteBoxes() {
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith(localPrefix)) localStorage.removeItem(key);
    }
}
