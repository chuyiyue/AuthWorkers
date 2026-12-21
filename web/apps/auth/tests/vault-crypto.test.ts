import { beforeAll, expect, test } from "vitest";
import {
    createVaultEnvelope,
    decryptEntry,
    encryptEntry,
    unwrapVaultKey,
} from "../src/services/auth-workers/vault/crypto";
import type {
    VaultEntry,
    VaultEnvelope,
} from "../src/services/auth-workers/vault/types";

const password = "synthetic vault passphrase";
const entry: VaultEntry = {
    sourceId: "kv",
    id: crypto.randomUUID(),
    issuer: "Fixture",
    account: "test@example.test",
    secret: "JBSWY3DPEHPK3PXP",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
    createdAt: 1,
    syncWithEnte: true,
    // Absent targets are normalised to `[]` (or the single legacy target) on
    // read, so the fixture states the list it expects back.
    syncTargetSourceIds: [],
    syncState: "pending",
    origin: "kv",
    updatedAt: 2,
    extra: { unknown: [1, 2] },
};
let envelope: VaultEnvelope;

beforeAll(async () => {
    envelope = await createVaultEnvelope(password);
});

test("wraps a random key and encrypts entries with fresh nonces", async () => {
    const key = await unwrapVaultKey(password, envelope);
    expect(key).toHaveLength(32);
    const box = await encryptEntry(entry, envelope.vaultId, 1, key);
    const another = await encryptEntry(entry, envelope.vaultId, 1, key);
    expect(box.nonce).not.toBe(another.nonce);
    expect(
        await decryptEntry(
            { ...box, id: entry.id, revision: 1, updatedAt: 2 },
            envelope.vaultId,
            key,
        ),
    ).toEqual(entry);
});

test("rejects wrong passwords, tampered envelopes and oversized KDF parameters", async () => {
    await expect(unwrapVaultKey("wrong fixture", envelope)).rejects.toThrow(
        "Incorrect vault password",
    );
    await expect(
        unwrapVaultKey(password, { ...envelope, vaultId: crypto.randomUUID() }),
    ).rejects.toThrow("damaged vault envelope");
    await expect(
        unwrapVaultKey(password, {
            ...envelope,
            kdf: { ...envelope.kdf, memLimit: 2 ** 32 },
        }),
    ).rejects.toThrow("unsupported");
});

test("authenticates ciphertext and binds the entry ID, revision and vault ID", async () => {
    const key = await unwrapVaultKey(password, envelope);
    const box = await encryptEntry(entry, envelope.vaultId, 1, key);
    const record = { ...box, id: entry.id, revision: 1, updatedAt: 2 };
    const ciphertext =
        (box.ciphertext.startsWith("A") ? "B" : "A") + box.ciphertext.slice(1);
    for (const altered of [
        { ...record, ciphertext },
        { ...record, revision: 2 },
        { ...record, id: crypto.randomUUID() },
    ]) {
        await expect(
            decryptEntry(altered, envelope.vaultId, key),
        ).rejects.toThrow("authentication");
    }
    await expect(
        decryptEntry(record, crypto.randomUUID(), key),
    ).rejects.toThrow("authentication");
});
