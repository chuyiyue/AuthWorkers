import { timingSafeEqual } from "node:crypto";
import { base64, derivePassword, parsePasswordHash } from "./password";

/**
 * The administrator password, held in the Worker's own KV.
 *
 * The vault keeps nothing in the browser, so a reload has to be able to derive
 * the account key again — and the account key is derived from the administrator
 * password. Something therefore has to carry that password back to the page
 * over the authenticated, `HttpOnly` session channel. The Worker does not learn
 * it: KV holds the same PBKDF2 record the login check uses, under its own salt,
 * so the value at rest is a hash and not a password.
 *
 * It is written on the next successful login after this ships and deleted on
 * sign-out, so "signing out means the master password next time" holds even if
 * the cookie is replayed.
 */

export const ACCOUNT_KEY = "auth:account";

export interface AccountRecord {
    /** PBKDF2 record of the administrator password, same format as the secret. */
    verifier: string;
    /** Salt for the client-side account key; public. */
    kdf: { salt: string; iterations: number };
    updatedAt: number;
}

interface SessionKV {
    get(key: string, type: "json"): Promise<unknown>;
    put(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}

export async function readAccount(kv: SessionKV | undefined) {
    if (!kv) return undefined;
    const value = (await kv.get(ACCOUNT_KEY, "json")) as AccountRecord | null;
    return value && typeof value.verifier === "string" ? value : undefined;
}

/**
 * Checks a candidate password against the stored record.
 *
 * @returns the record on a match; `undefined` for a wrong password.
 */
export async function provesPassword(
    kv: SessionKV | undefined,
    candidate: string,
) {
    const account = await readAccount(kv);
    if (!account) return undefined;
    const hash = parsePasswordHash(account.verifier);
    if (!hash) return undefined;
    const derived = new Uint8Array(await derivePassword(candidate, hash.salt));
    if (derived.length !== hash.hash.length) return undefined;
    return timingSafeEqual(derived, hash.hash) ? account : undefined;
}

/**
 * Seeds the record on login. The client sends the salt so its derivation and
 * this verifier agree on the parameters, but the verifier itself is computed
 * from the password the Worker just checked.
 */
export async function rememberPassword(
    kv: SessionKV,
    password: string,
    kdf: { salt: string; iterations: number },
) {
    const salt = Uint8Array.from(atob(kdf.salt), (byte) => byte.charCodeAt(0));
    const hash = new Uint8Array(await derivePassword(password, salt));
    const verifier = `pbkdf2-sha256$${kdf.iterations}$${base64(salt)}$${base64(hash)}`;
    const record: AccountRecord = {
        verifier,
        kdf: { salt: kdf.salt, iterations: kdf.iterations },
        updatedAt: Date.now(),
    };
    await kv.put(ACCOUNT_KEY, JSON.stringify(record));
    return record;
}

export async function forgetPassword(kv: SessionKV | undefined) {
    if (kv) await kv.delete(ACCOUNT_KEY);
}
