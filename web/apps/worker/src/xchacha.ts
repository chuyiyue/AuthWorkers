/**
 * XChaCha20-Poly1305 (IETF) in plain TypeScript, for the one place the Worker
 * has to open a vault entry by itself: an MCP `get_code` call.
 *
 * Why this is here and not a dependency:
 *
 * - The browser already seals every entry with libsodium's
 *   `crypto_aead_xchacha20poly1305_ietf_encrypt` (`packages/base/crypto/xchacha.ts`),
 *   and the Worker now has to read those boxes. libsodium's package is a wasm
 *   blob far too large for a Worker bundle, so the two primitives it needs —
 *   HChaCha20 + ChaCha20 and Poly1305 — are implemented here directly on top of
 *   the runtime's own arithmetic.
 * - The construction is the one RFC 8439 fixes and libsodium implements:
 *   24-byte nonce, the last 8 bytes of the HChaCha20 subkey derivation, a
 *   32-bit block counter starting at 0 for the Poly1305 key and at 1 for the
 *   ciphertext, a 16-byte tag appended to the ciphertext, and the AAD padded to
 *   a 16-byte boundary before the ciphertext is authenticated.
 * - Interoperability is not assumed: `tests/xchacha.test.ts` checks the RFC 8439
 *   §2.8.2 vector for the shared core and a box produced by libsodium itself
 *   (synthetic key and plaintext, written down as a fixture), so a change here
 *   that breaks the wire format fails the suite.
 *
 * The tag comparison is constant-time. This is not a secret-dependent timing
 * channel that matters in a Worker (nothing here is compared against a user's
 * input one byte at a time across requests), but it costs nothing to do right.
 */

const SIGMA = new Uint32Array([
    0x61707865, 0x3320646e, 0x79622d32, 0x6b206574,
]);

/** Little-endian u32 read; `noUncheckedIndexedAccess` needs the `?? 0`. */
const readU32 = (bytes: Uint8Array, offset: number) =>
    ((bytes[offset] ?? 0) |
        ((bytes[offset + 1] ?? 0) << 8) |
        ((bytes[offset + 2] ?? 0) << 16) |
        ((bytes[offset + 3] ?? 0) << 24)) >>>
    0;

const writeU32 = (bytes: Uint8Array, offset: number, value: number) => {
    bytes[offset] = value & 0xff;
    bytes[offset + 1] = (value >>> 8) & 0xff;
    bytes[offset + 2] = (value >>> 16) & 0xff;
    bytes[offset + 3] = (value >>> 24) & 0xff;
};

const rotl = (value: number, count: number) =>
    ((value << count) | (value >>> (32 - count))) >>> 0;

/** One ChaCha20 quarter round, in place. */
const quarterRound = (
    state: Uint32Array,
    a: number,
    b: number,
    c: number,
    d: number,
) => {
    state[a] = (state[a]! + state[b]!) >>> 0;
    state[d] = rotl(state[d]! ^ state[a]!, 16);
    state[c] = (state[c]! + state[d]!) >>> 0;
    state[b] = rotl(state[b]! ^ state[c]!, 12);
    state[a] = (state[a]! + state[b]!) >>> 0;
    state[d] = rotl(state[d]! ^ state[a]!, 8);
    state[c] = (state[c]! + state[d]!) >>> 0;
    state[b] = rotl(state[b]! ^ state[c]!, 7);
};

/**
 * The ChaCha20 block function: 20 rounds over the input state, added back to
 * it. `input` is the 16-word state, `output` its 64-byte little-endian form.
 */
function chacha20Block(input: Uint32Array): Uint8Array {
    const working = new Uint32Array(input);
    for (let round = 0; round < 10; round++) {
        quarterRound(working, 0, 4, 8, 12);
        quarterRound(working, 1, 5, 9, 13);
        quarterRound(working, 2, 6, 10, 14);
        quarterRound(working, 3, 7, 11, 15);
        quarterRound(working, 0, 5, 10, 15);
        quarterRound(working, 1, 6, 11, 12);
        quarterRound(working, 2, 7, 8, 13);
        quarterRound(working, 3, 4, 9, 14);
    }
    const out = new Uint8Array(64);
    for (let word = 0; word < 16; word++) {
        writeU32(out, word * 4, (working[word]! + input[word]!) >>> 0);
    }
    return out;
}

/**
 * HChaCha20: the block function without the final addition and with the last
 * four words of the state returned as the subkey. This is what turns a 24-byte
 * nonce into a 32-byte subkey plus an 8-byte nonce.
 */
export function hchacha20(key: Uint8Array, nonce16: Uint8Array): Uint8Array {
    if (key.length !== 32) throw new Error("HChaCha20 needs a 32-byte key");
    if (nonce16.length !== 16)
        throw new Error("HChaCha20 needs a 16-byte nonce");
    const state = new Uint32Array(16);
    state.set(SIGMA, 0);
    for (let word = 0; word < 8; word++) state[4 + word] = readU32(key, word * 4);
    for (let word = 0; word < 4; word++)
        state[12 + word] = readU32(nonce16, word * 4);
    for (let round = 0; round < 10; round++) {
        quarterRound(state, 0, 4, 8, 12);
        quarterRound(state, 1, 5, 9, 13);
        quarterRound(state, 2, 6, 10, 14);
        quarterRound(state, 3, 7, 11, 15);
        quarterRound(state, 0, 5, 10, 15);
        quarterRound(state, 1, 6, 11, 12);
        quarterRound(state, 2, 7, 8, 13);
        quarterRound(state, 3, 4, 9, 14);
    }
    const out = new Uint8Array(32);
    for (let word = 0; word < 4; word++)
        writeU32(out, word * 4, state[word]!);
    for (let word = 0; word < 4; word++)
        writeU32(out, 16 + word * 4, state[12 + word]!);
    return out;
}

/**
 * The ChaCha20 keystream XOR, with the 32-bit counter and the IETF 12-byte
 * nonce layout the AEAD uses.
 */
function chacha20Xor(
    key: Uint8Array,
    nonce12: Uint8Array,
    counter: number,
    input: Uint8Array,
): Uint8Array {
    if (key.length !== 32) throw new Error("ChaCha20 needs a 32-byte key");
    if (nonce12.length !== 12) throw new Error("ChaCha20 needs a 12-byte nonce");
    const state = new Uint32Array(16);
    state.set(SIGMA, 0);
    for (let word = 0; word < 8; word++) state[4 + word] = readU32(key, word * 4);
    state[12] = counter >>> 0;
    for (let word = 0; word < 3; word++)
        state[13 + word] = readU32(nonce12, word * 4);
    const out = new Uint8Array(input.length);
    let offset = 0;
    for (;;) {
        const block = chacha20Block(state);
        state[12] = (state[12]! + 1) >>> 0;
        const take = Math.min(64, input.length - offset);
        for (let i = 0; i < take; i++)
            out[offset + i] = (input[offset + i] ?? 0) ^ (block[i] ?? 0);
        offset += take;
        if (offset >= input.length) return out;
    }
}

/* -------------------------------------------------------------------------- */
/* Poly1305                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Poly1305, straight from RFC 8439 §2.5 over `BigInt`.
 *
 * The usual implementation keeps five 26-bit limbs in doubles; this one keeps
 * the accumulator as one integer, because the amount of data a vault entry
 * carries is a few hundred bytes and clarity is worth more here than the
 * constant factor a limb scheduler would buy. `h = ((h + block) * r) mod
 * (2^130 - 5)` and `tag = (h + s) mod 2^128`, with `r` clamped and every block
 * — including the last, partial one — carrying its trailing 1 bit.
 */
function poly1305(key: Uint8Array, message: Uint8Array): Uint8Array {
    if (key.length !== 32) throw new Error("Poly1305 needs a 32-byte key");
    const little = (bytes: Uint8Array) => {
        let value = BigInt(0);
        for (let i = bytes.length - 1; i >= 0; i--)
            value = (value << BigInt(8)) | BigInt(bytes[i]!);
        return value;
    };
    const modulo = (1n << 130n) - 5n;
    const r =
        little(key.subarray(0, 16)) &
        0x0ffffffc0ffffffc0ffffffc0fffffffn;
    const s = little(key.subarray(16, 32));
    let h = 0n;
    for (let offset = 0; offset < message.length; offset += 16) {
        const block = message.subarray(offset, offset + 16);
        const number = little(block) + (1n << BigInt(8 * block.length));
        h = ((h + number) * r) % modulo;
    }
    let tag = (h + s) % (1n << 128n);
    const bytes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
        bytes[i] = Number(tag & 0xffn);
        tag >>= 8n;
    }
    return bytes;
}

/* -------------------------------------------------------------------------- */
/* AEAD                                                                       */
/* -------------------------------------------------------------------------- */

const NONCE_BYTES = 24;
const TAG_BYTES = 16;

/** The 16-byte block both the AAD and the ciphertext are padded to. */
function padTo16(bytes: Uint8Array): Uint8Array {
    const padded = new Uint8Array(Math.ceil(bytes.length / 16) * 16);
    padded.set(bytes);
    return padded;
}

const lengthBlock = (aadLength: number, textLength: number) => {
    const block = new Uint8Array(16);
    writeU32(block, 0, aadLength % 2 ** 32);
    writeU32(block, 4, Math.floor(aadLength / 2 ** 32));
    writeU32(block, 8, textLength % 2 ** 32);
    writeU32(block, 12, Math.floor(textLength / 2 ** 32));
    return block;
};

/**
 * The MAC input: AAD, its padding, the ciphertext, its padding, and the two
 * lengths. RFC 8439 §2.8, unchanged for the XChaCha variant.
 */
function macInput(aad: Uint8Array, ciphertext: Uint8Array) {
    const paddedAad = padTo16(aad);
    const paddedCipher = padTo16(ciphertext);
    const input = new Uint8Array(
        paddedAad.length + paddedCipher.length + 16,
    );
    input.set(paddedAad, 0);
    input.set(paddedCipher, paddedAad.length);
    input.set(
        lengthBlock(aad.length, ciphertext.length),
        paddedAad.length + paddedCipher.length,
    );
    return input;
}

/** The subkey and nonce a 24-byte XChaCha nonce maps to. */
function subkey(key: Uint8Array, nonce: Uint8Array) {
    if (key.length !== 32) throw new Error("XChaCha20 needs a 32-byte key");
    if (nonce.length !== NONCE_BYTES)
        throw new Error("XChaCha20 needs a 24-byte nonce");
    const prefix = nonce.subarray(0, 16);
    const derived = hchacha20(key, prefix);
    const ietf = new Uint8Array(12);
    ietf.set(nonce.subarray(16, 24), 4);
    return { derived, ietf };
}

/** Compares two tags without an early exit. */
function tagsEqual(a: Uint8Array, b: Uint8Array) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
    return diff === 0;
}

/**
 * Seals `plaintext` under `key` with a caller-supplied nonce.
 *
 * Encryption is only here so the tests can build libsodium-shaped fixtures and
 * so a round trip is provable; the Worker itself only ever opens boxes.
 */
export function sealXChaCha20Poly1305(
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    aad: Uint8Array,
): { ciphertext: Uint8Array; tag: Uint8Array } {
    const { derived, ietf } = subkey(key, nonce);
    const polyKey = chacha20Xor(
        derived,
        ietf,
        0,
        new Uint8Array(32),
    );
    const ciphertext = chacha20Xor(derived, ietf, 1, plaintext);
    const tag = poly1305(polyKey, macInput(aad, ciphertext));
    return { ciphertext, tag };
}

/**
 * Opens a box produced by `crypto_aead_xchacha20poly1305_ietf_encrypt` (what
 * the browser writes) or by `sealXChaCha20Poly1305` above.
 *
 * Returns `undefined` — never an exception, never a partial plaintext — when
 * the tag does not authenticate. That is the one behaviour every caller of this
 * function depends on: a damaged or forged entry must be indistinguishable from
 * an entry that is not there.
 */
export function openXChaCha20Poly1305(
    key: Uint8Array,
    nonce: Uint8Array,
    ciphertext: Uint8Array,
    tag: Uint8Array,
    aad: Uint8Array,
): Uint8Array | undefined {
    if (tag.length !== TAG_BYTES) return undefined;
    try {
        const { derived, ietf } = subkey(key, nonce);
        const polyKey = chacha20Xor(derived, ietf, 0, new Uint8Array(32));
        const expected = poly1305(polyKey, macInput(aad, ciphertext));
        if (!tagsEqual(expected, tag)) return undefined;
        return chacha20Xor(derived, ietf, 1, ciphertext);
    } catch {
        return undefined;
    }
}

/** The Poly1305 tag alone, for the RFC 8439 vector test. */
export const poly1305Tag = poly1305;

/** The HChaCha20 subkey, for the RFC 8439 / draft-irtf-cfrg-xchacha vectors. */
export { chacha20Xor as chacha20 };

export const XCHACHA = { keyBytes: 32, nonceBytes: NONCE_BYTES, tagBytes: TAG_BYTES };
