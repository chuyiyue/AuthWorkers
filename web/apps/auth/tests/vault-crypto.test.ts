import { expect, test } from "vitest";
import {
    createVaultEnvelope,
    decryptEntry,
    encryptEntry,
    newVaultKey,
    sealVaultEnvelope,
    unwrapLegacyEnvelope,
} from "../src/services/auth-workers/vault/crypto";
import type {
    VaultEntry,
    VaultEnvelope,
} from "../src/services/auth-workers/vault/types";
import { isWrappedVaultKey, sealVaultKey } from "./fixtures/worker-bridge";

/**
 * The vault's cryptography after the vault password was removed.
 *
 * Two things have to hold at once: a new envelope is a wrap nobody can open
 * (so a KV dump on its own is worthless), and an old envelope still opens with
 * the vault password it was created with, for the one-time migration and never
 * again. Entries are unchanged: same XChaCha20-Poly1305, same AAD.
 */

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

test("a new envelope wraps the key under a random wrap nobody holds", async () => {
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    expect(key).toHaveLength(32);
    // The stored record is a box and nothing else: no salt that derives it, and
    // no way back without the wrapping key the caller dropped.
    expect(Object.keys(envelope).sort()).toEqual([
        "ciphertext",
        "kdf",
        "nonce",
        "vaultId",
        "version",
    ]);
    await expect(unwrapLegacyEnvelope("", envelope)).resolves.toBeUndefined();
    await expect(
        unwrapLegacyEnvelope("synthetic vault passphrase", envelope),
    ).resolves.toBeUndefined();
    // The kdf field is inert: the same envelope one memLimit up is still a
    // valid record with the same seal, and still opens for nobody.
    await expect(
        unwrapLegacyEnvelope("synthetic vault passphrase", {
            ...envelope,
            kdf: { ...envelope.kdf, memLimit: 64 * 1024 * 1024 },
        }),
    ).resolves.toBeUndefined();
    key.fill(0);
});

test("re-sealing keeps the vault id, the key and every entry's ciphertext", async () => {
    const key = newVaultKey();
    const before = await createVaultEnvelope(key);
    const box = await encryptEntry(entry, before.vaultId, 1, key);
    const after = await sealVaultEnvelope(before, key);
    expect(after.vaultId).toBe(before.vaultId);
    expect(after.ciphertext).not.toBe(before.ciphertext);
    expect(after.nonce).not.toBe(before.nonce);
    // Entries are untouched by the migration: same ciphertext, same AAD, so
    // the record written before it still decrypts after it.
    await expect(
        decryptEntry(
            { ...box, id: entry.id, revision: 1, updatedAt: 2 },
            after.vaultId,
            key,
        ),
    ).resolves.toEqual(entry);
    key.fill(0);
});

test("encrypts entries with fresh nonces and binds id, revision and vault", async () => {
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    const box = await encryptEntry(entry, envelope.vaultId, 1, key);
    const another = await encryptEntry(entry, envelope.vaultId, 1, key);
    expect(box.nonce).not.toBe(another.nonce);
    await expect(
        decryptEntry(
            { ...box, id: entry.id, revision: 1, updatedAt: 2 },
            envelope.vaultId,
            key,
        ),
    ).resolves.toEqual(entry);
    const ciphertext =
        (box.ciphertext.startsWith("A") ? "B" : "A") + box.ciphertext.slice(1);
    const record = { ...box, id: entry.id, revision: 1, updatedAt: 2 };
    for (const altered of [
        { ...record, ciphertext },
        { ...record, revision: 2 },
        { ...record, id: crypto.randomUUID() },
    ])
        await expect(
            decryptEntry(altered, envelope.vaultId, key),
        ).rejects.toThrow("authentication");
    await expect(
        decryptEntry(record, crypto.randomUUID(), key),
    ).rejects.toThrow("authentication");
    await expect(decryptEntry(record, envelope.vaultId, new Uint8Array(32)))
        .rejects.toThrow("authentication");
    key.fill(0);
});

test("rejects an envelope that is not the shape the version writes", async () => {
    const key = newVaultKey();
    const envelope = await createVaultEnvelope(key);
    await expect(
        unwrapLegacyEnvelope("synthetic vault passphrase", {
            ...envelope,
            version: 2,
        } as unknown as VaultEnvelope),
    ).rejects.toThrow("Invalid or unsupported vault envelope");
    await expect(
        unwrapLegacyEnvelope("synthetic vault passphrase", {
            ...envelope,
            ciphertext: "",
        } as unknown as VaultEnvelope),
    ).rejects.toThrow("Invalid or unsupported vault envelope");
    await expect(sealVaultEnvelope(envelope, new Uint8Array(16))).rejects.toThrow(
        "Invalid vault key",
    );
    key.fill(0);
});

/**
 * The wrapped-key record the Worker keeps in KV.
 *
 * These assertions are the reason the deployment secret is not decoration: the
 * record is sealed under a key derived from `SESSION_SECRET`, so a dump of KV
 * alone yields nothing, and a rotated secret makes the record unreadable rather
 * than silently wrong.
 */
test("the kv record is sealed under the deployment secret and its own vault", async () => {
    const secret = "fixture-session-secret-0000000000000000";
    const other = "fixture-session-secret-1111111111111111";
    const vaultKey = newVaultKey();
    const vaultId = crypto.randomUUID();
    const record = await sealVaultKey(secret, vaultId, vaultKey);
    expect(isWrappedVaultKey(record)).toBe(true);
    expect(record.vaultId).toBe(vaultId);
    // Nothing of the key is in the clear.
    expect(record.ciphertext).not.toContain(
        btoa(String.fromCharCode(...vaultKey)),
    );

    const { openVaultKey } = await import("./fixtures/worker-bridge");
    await expect(openVaultKey(secret, record)).resolves.toEqual(vaultKey);
    // Another deployment's secret, another vault id, one flipped byte: all
    // refuse rather than return a wrong key.
    await expect(openVaultKey(other, record)).resolves.toBeUndefined();
    await expect(
        openVaultKey(secret, { ...record, vaultId: crypto.randomUUID() }),
    ).resolves.toBeUndefined();
    const flipped =
        (record.ciphertext.startsWith("A") ? "B" : "A") +
        record.ciphertext.slice(1);
    await expect(
        openVaultKey(secret, { ...record, ciphertext: flipped }),
    ).resolves.toBeUndefined();
    // A record with an extra field is damaged, not merely different.
    expect(isWrappedVaultKey({ ...record, note: "x" })).toBe(false);
    vaultKey.fill(0);
});
