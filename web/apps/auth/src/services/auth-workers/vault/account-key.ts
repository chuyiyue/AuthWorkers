/**
 * The keys the locked device works with, and the identity KV files them under.
 *
 * There is no local storage in this design (Roye 02:18): the browser keeps
 * nothing between page loads except the HttpOnly session cookie the Worker set.
 * Everything the vault needs while it is locked therefore has to be either
 * re-derived or fetched, which is what this module is for.
 *
 * - The *account key* is derived from the administrator password. The page reads
 *   that password from the session endpoint, the only channel that carries it,
 *   and it lives in memory for as long as the tab does.
 * - The *device* is an HMAC of the account key with a fixed label. It is a name,
 *   not a credential: every route that hands out ciphertext also wants the
 *   account proof, so knowing it buys nothing.
 * - The *marker* is a second HMAC of the account key, kept inside the device
 *   record and used inside the PIN tags, so the Worker can compare a record's
 *   label without being able to compute it.
 *
 * The client hashes everything before it leaves; the Worker never sees the
 * password, the seed or the derived keys.
 */

const encoder = new TextEncoder();

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const bufferSource = (bytes: Uint8Array) =>
    bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

async function hmac(key: Uint8Array, label: string) {
    const material = await crypto.subtle.importKey(
        "raw",
        bufferSource(key),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
    );
    const tag = await crypto.subtle.sign("HMAC", material, encoder.encode(label));
    return new Uint8Array(tag);
}

/**
 * @returns a 32-byte key for this account. The real account key is derived from
 * the administrator password with the same PBKDF2 parameters as the PIN box; a
 * wrong password produces a different key, so KV simply has no record for the
 * device that names it and the caller asks for the master password. That is the
 * check: nothing has to compare the password to anything.
 */
export async function deriveAccountKey(
    password: string,
    kdf: { salt: string; iterations: number },
) {
    const material = await crypto.subtle.importKey(
        "raw",
        encoder.encode(`auth-workers:account:${password}`),
        "PBKDF2",
        false,
        ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            hash: "SHA-256",
            salt: bufferSource(
                Uint8Array.from(atob(kdf.salt), (byte) => byte.charCodeAt(0)),
            ),
            iterations: kdf.iterations,
        },
        material,
        256,
    );
    return new Uint8Array(bits);
}

/**
 * The account kdf: public, fixed, and deliberately not secret.
 *
 * It salts the derivation of the account key from the vault password. A random
 * per-browser salt would be better against precomputation, but it would also
 * change the device name on every page load, and the browser stores nothing to
 * remember it by. A stable value names the same browser for as long as the
 * password is the same, which is what the PIN depends on; the password itself
 * and the work factor are what make guessing expensive.
 */
export const accountKdf = {
    salt: base64(
        new TextEncoder().encode("auth-workers:vault-account").slice(0, 16),
    ),
    iterations: 600_000,
};

export const freshAccountKdf = () => ({ ...accountKdf });

export const deviceId = (accountKey: Uint8Array) =>
    hmac(accountKey, "auth-workers:device").then(base64);

/**
 * The label a PIN tag is built on.
 *
 * It is derived from the account key alone, so it is the same on every browser
 * signed in to the account and nothing has to be remembered locally: the device
 * record in KV carries it, and the client recomputes it from the password it
 * proved. The Worker can compare a tag against it without holding either.
 */
export const deviceMarker = (accountKey: Uint8Array) =>
    hmac(accountKey, "auth-workers:device-marker").then(base64);

/**
 * `torig` is a fixed label sealed with the account key: the Worker only ever
 * holds it as ciphertext, and only the right password turns it back into the
 * string that goes inside a PIN tag. Recording it in the device row lets a
 * browser the account unlocked rebuild the same tags without storing anything.
 */
export async function deviceIdentity(
    accountKey: Uint8Array,
    torig: { ciphertext: string; nonce: string },
) {
    const [device, marker] = await Promise.all([
        deviceId(accountKey),
        deviceMarker(accountKey),
    ]);
    return { device, marker, torig, seenAt: Date.now() };
}

/**
 * The label inside a PIN tag.
 *
 * It has to be the same string on the day the PIN is set and on the day it is
 * used, and it must not be something the Worker can compute: it comes out of the
 * sealed record with the account key. The seed is the entropy; the prefix only
 * keeps the label namespaced.
 */
export const torigLabel = () => "auth-workers:device-torig";

/** Seals the label; the Worker stores the box and never the plaintext. */
export async function encryptTorig(accountKey: Uint8Array) {
    const material = await crypto.subtle.importKey(
        "raw",
        bufferSource(accountKey),
        "AES-GCM",
        false,
        ["encrypt"],
    );
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
        await crypto.subtle.encrypt(
            { name: "AES-GCM", iv: nonce },
            material,
            encoder.encode(torigLabel()),
        ),
    );
    return { ciphertext: base64(ciphertext), nonce: base64(nonce) };
}

/**
 * Opens the sealed seed label. The Worker stores it as ciphertext; a locked
 * browser gets it back with the account key and uses it inside the PIN tags, so
 * the same PIN produces the same tag name on every reopen.
 */
export async function decryptTorig(
    box: { ciphertext: string; nonce: string },
    accountKey: Uint8Array,
) {
    const material = await crypto.subtle.importKey(
        "raw",
        bufferSource(accountKey),
        "AES-GCM",
        false,
        ["decrypt"],
    );
    const bytes = new Uint8Array(
        await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: unbase64(box.nonce) },
            material,
            bufferSource(unbase64(box.ciphertext)),
        ),
    );
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } finally {
        bytes.fill(0);
    }
}

const unbase64 = (value: string) =>
    Uint8Array.from(atob(value), (byte) => byte.charCodeAt(0));
