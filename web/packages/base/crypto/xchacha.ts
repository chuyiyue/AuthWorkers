import sodium from "libsodium-wrappers-sumo";

export async function deriveArgon2idKey(
    password: string,
    salt: Uint8Array,
    opsLimit: number,
    memLimit: number,
) {
    await sodium.ready;
    const bytes = sodium.from_string(password);
    try {
        return sodium.crypto_pwhash(
            32,
            bytes,
            salt,
            opsLimit,
            memLimit,
            sodium.crypto_pwhash_ALG_ARGON2ID13,
        );
    } finally {
        bytes.fill(0);
    }
}

export async function sealXChaCha(
    bytes: Uint8Array,
    aad: string,
    key: Uint8Array,
) {
    await sodium.ready;
    const nonce = sodium.randombytes_buf(
        sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES,
    );
    const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
        bytes,
        aad,
        null,
        nonce,
        key,
    );
    const encode = (value: Uint8Array) =>
        sodium.to_base64(value, sodium.base64_variants.ORIGINAL);
    return { ciphertext: encode(ciphertext), nonce: encode(nonce) };
}

export async function openXChaCha(
    box: { ciphertext: string; nonce: string },
    aad: string,
    key: Uint8Array,
) {
    await sodium.ready;
    const decode = (value: string) =>
        sodium.from_base64(value, sodium.base64_variants.ORIGINAL);
    return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
        null,
        decode(box.ciphertext),
        aad,
        decode(box.nonce),
        key,
    );
}
