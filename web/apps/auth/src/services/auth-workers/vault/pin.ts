/**
 * PIN material, computed in the browser and stored in KV as ciphertext only.
 *
 * Roye 02:17 plus the 02:18 correction, in the shape the Android client already
 * uses: the PIN does not live on the device, and the server never holds a value
 * that can be attacked offline.
 *
 * What KV keeps is
 *
 * - the vault data key, sealed under a key the PIN stages hide,
 * - `tag`: HMAC(pin key, mode + marker) — the record's *name*, so the right PIN
 *   is what finds the record at all,
 * - `gen`: HMAC(pin key, mode + torig) — a one-time tag the Worker compares and
 *   then rotates, so two guesses on one record never reuse the nonce,
 * - `aux`: the search data the client precomputes, the same idea, a few stages
 *   of public material that name a record for any PIN. It carries no key.
 *
 * Nothing held is a verifier. A wrong PIN does not fail a comparison, it names a
 * record that does not exist, and the attempt counters that stop a brute force
 * live in the Worker: per device, per account, with a cooldown that doubles.
 * Meanwhile the record that *was* named can only ever be guessed with the value
 * it currently carries, so once the budget runs out, only the master password
 * can put a new PIN in place.
 *
 * A record is single-use on purpose. Sealing it absorbs a secret the opener can
 * only reach through the box key, so a replay against a rotated record fails
 * before it yields anything; the client re-seals a fresh record each time the PIN
 * is set or changed.
 */

import type { CipherBox, VaultPinBox } from "./types";
import { openXChaCha, sealXChaCha } from "ente-base/crypto/xchacha";

export const pinLength = { min: 4, max: 12 } as const;
/**
 * PBKDF2-SHA256 work factor for a new PIN box.
 *
 * Doubled from 600 000 by SEC-03/SEC-09: the box is the one piece of stored
 * material that can be attacked offline (two stages of `aux` validate a
 * candidate without the Worker), so the per-candidate cost is the only thing
 * standing between a leaked KV and a 10 000-guess PIN. The number lives inside
 * each box, so raising it is not a migration: an existing box still opens with
 * the iterations it was written with, and only a new PIN pays the new cost. The
 * length floor (4) is a product decision and is left alone, see
 * `REPORT-SECURITY-FIX.md`.
 */
export const pinIterations = 1_200_000;

/** A PIN is digits only: a numeric keypad cannot type anything else. */
export const isPinFormat = (pin: string) =>
    /^\d+$/.test(pin) &&
    pin.length >= pinLength.min &&
    pin.length <= pinLength.max;

/** Everything the client needs to derive the key again; all public. */
export interface PinKdf {
    salt: string;
    iterations: number;
}

/** The label set the client mixes into the tags. All fetched from KV. */
export interface PinTagLabels {
    mode: "pin";
    marker: string;
    torig: string;
}

const pinAad = (vaultId: string) =>
    JSON.stringify(["auth-workers:vault-pin", vaultId, 1]);

const stageAad = (vaultId: string, op: number) =>
    `${pinAad(vaultId)}:stage:${op}`;

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const unbase64 = (value: string) =>
    Uint8Array.from(atob(value), (byte) => byte.charCodeAt(0));

/** WebCrypto wants a plain `ArrayBuffer` view, not a shared one. */
const bufferSource = (bytes: Uint8Array) =>
    bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

export function freshPinKdf(): PinKdf {
    return {
        salt: base64(crypto.getRandomValues(new Uint8Array(16))),
        iterations: pinIterations,
    };
}

/** @returns the 32-byte key wrapping the vault key for this PIN and salt. */
export async function derivePinKey(pin: string, kdf: PinKdf) {
    const material = await crypto.subtle.importKey(
        "raw",
        bufferSource(new TextEncoder().encode(pin)),
        "PBKDF2",
        false,
        ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            hash: "SHA-256",
            salt: bufferSource(unbase64(kdf.salt)),
            iterations: kdf.iterations,
        },
        material,
        256,
    );
    return new Uint8Array(bits);
}

const hmac = async (key: Uint8Array, label: string) => {
    const material = await crypto.subtle.importKey(
        "raw",
        bufferSource(key),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
    );
    return new Uint8Array(
        await crypto.subtle.sign(
            "HMAC",
            material,
            bufferSource(new TextEncoder().encode(label)),
        ),
    );
};

const xor = (a: Uint8Array, b: Uint8Array) => {
    const out = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = a[i]! ^ b[i]!;
    return out;
};

/** The record's name: what the client asks KV for. A wrong PIN names nothing. */
export const pinTag = async (pinKey: Uint8Array, labels: PinTagLabels) =>
    base64(
        await hmac(
            pinKey,
            `auth-workers:pin-tag:${labels.mode}:${labels.marker}`,
        ),
    );

/**
 * The one-time tag the Worker compares and rotates. `torig` is inside it, so a
 * record only opens for the browser that made it.
 */
export const pinGen = async (pinKey: Uint8Array, labels: PinTagLabels) =>
    base64(
        await hmac(
            pinKey,
            `auth-workers:pin-gen:${labels.mode}:${labels.torig}`,
        ),
    );

/**
 * The pin key's own name, for the case where the Worker needs to recognise the
 * record of a POSTed `gen` without being able to compute either tag.
 */
export const pinKeyId = async (pinKey: Uint8Array) =>
    base64(await hmac(pinKey, "auth-workers:pin-key"));

/**
 * Builds a box for `pin`.
 *
 * The data key is sealed under a key the PIN stages hide: two random seeds are
 * sealed separately, and their XOR is what opens the box. Neither seed is in the
 * stored bytes, so the opener has to reach both through the PIN, and the box
 * itself carries no verifier to attack: it is one confidential payload, not a
 * comparison.
 */
export async function createPinBox(
    pin: string,
    key: Uint8Array,
    vaultId: string,
    labels: PinTagLabels,
    kdf = freshPinKdf(),
): Promise<VaultPinBox> {
    const derived = await derivePinKey(pin, kdf);
    try {
        const seed1 = crypto.getRandomValues(new Uint8Array(32));
        const seed2 = crypto.getRandomValues(new Uint8Array(32));
        const boxKey = xor(seed1, seed2);
        const inner = await sealXChaCha(key.slice(), stageAad(vaultId, 0), boxKey);
        boxKey.fill(0);
        const stage1 = await sealXChaCha(seed1, stageAad(vaultId, 1), derived);
        const stage2 = await sealXChaCha(seed2, stageAad(vaultId, 2), derived);
        seed1.fill(0);
        seed2.fill(0);
        const aux = JSON.stringify({ stages: [stage1, stage2] });
        return {
            ...kdf,
            ciphertext: inner.ciphertext,
            nonce: inner.nonce,
            aux,
            tag: await pinTag(derived, labels),
            gen: await pinGen(derived, labels),
        };
    } finally {
        derived.fill(0);
    }
}

/**
 * Opens a sealed vault key.
 *
 * A wrong PIN never reaches here: the Worker only hands the ciphertext over once
 * the tag named the record and the rotated `gen` matched, so a failure is a stale
 * record or a damaged box, and the caller asks for the master password instead.
 */
export async function openPinBox(
    pin: string,
    box: Pick<
        VaultPinBox,
        "ciphertext" | "nonce" | "salt" | "iterations" | "aux"
    >,
    vaultId: string,
) {
    const derived = await derivePinKey(pin, box);
    let boxKey: Uint8Array | undefined;
    try {
        boxKey = await boxKeyFor(derived, box.aux, vaultId);
        const key = await openXChaCha(
            { ciphertext: box.ciphertext, nonce: box.nonce },
            stageAad(vaultId, 0),
            boxKey,
        );
        if (key.length !== 32) throw new Error("Unexpected vault key length");
        return key;
    } finally {
        boxKey?.fill(0);
        derived.fill(0);
    }
}

/** Reads the two seeds back and XORs them into stage 0's key. */
async function boxKeyFor(
    pinKey: Uint8Array,
    aux: string,
    vaultId: string,
) {
    const parsed = JSON.parse(aux) as { stages?: CipherBox[] };
    if (!Array.isArray(parsed.stages) || parsed.stages.length !== 2)
        throw new Error("Damaged PIN box");
    const seeds: Uint8Array[] = [];
    for (let op = 1; op <= 2; op++) {
        const seed = await openXChaCha(
            parsed.stages[op - 1]!,
            stageAad(vaultId, op),
            pinKey,
        );
        seeds.push(seed);
    }
    const boxKey = xor(seeds[0]!, seeds[1]!);
    for (const seed of seeds) seed.fill(0);
    return boxKey;
}

export { unbase64 };
