import { timingSafeEqual } from "node:crypto";
import { base64, derivePassword, parsePasswordHash } from "./password";

/**
 * The account kdf record, held in the Worker's own KV.
 *
 * It exists for one thing: the salt the client derives its *account key* from
 * has to be the same on every page load, or the device name changes and the PIN
 * stops finding its record. The Worker stores that public salt, and a PBKDF2
 * verifier of the administrator password next to it so the record can be
 * recognised as the one for the password the caller proved.
 *
 * What it is not: a way to hand the password back. Nothing in KV is a value an
 * endpoint can trade for the plaintext — the verifier is a one-way digest under
 * its own salt, and no route compares it against a caller-supplied value and
 * answers with anything derived from it. The vault password lives for one page
 * load in the browser's memory and nowhere else, which is why a reload asks for
 * it.
 *
 * The record is written on the next successful login after this ships and left
 * alone on sign-out: it is public key material, not a session, and the sessions
 * it was once tied to are revoked by `auth:epoch` in `session.ts`.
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
 * Only the account-key salt is ever handed out; the answer says whether the
 * candidate matched and nothing else. No caller can turn a match into the
 * password, and none asks for the verifier.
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
