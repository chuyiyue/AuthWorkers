import { afterEach, expect, test, vi } from "vitest";
import { createVaultEnvelope } from "../src/services/auth-workers/vault/crypto";
import type {
    EncryptedEntry,
    VaultOtp,
} from "../src/services/auth-workers/vault/types";
import {
    addEntry,
    getEntries,
    isUnlocked,
    lock,
    setPendingPassword,
    unlock,
} from "../src/services/auth-workers/vault/vault-session";

const password = "synthetic session password";
const otp: VaultOtp = {
    issuer: "Synthetic",
    account: "fixture@test.invalid",
    secret: "my",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
};

afterEach(() => {
    lock();
    vi.unstubAllGlobals();
});

test("consumes the pending password, keeps requests opaque, and reloads after unlocking", async () => {
    const envelope = await createVaultEnvelope(password);
    let encrypted: EncryptedEntry | undefined;
    const respond = (data: unknown) =>
        Promise.resolve(Response.json({ success: true, data }));
    const fetch = vi.fn<typeof globalThis.fetch>((url, init) => {
        if (url === "/api/v1/vault" && init?.method === "GET") {
            const entries = encrypted
                ? [{ id: encrypted.id, revision: 1, updatedAt: 1 }]
                : [];
            return respond({
                envelope,
                index: { vaultRevision: entries.length, entries },
                vaultRevision: entries.length,
            });
        }
        if (url === "/api/v1/vault/entries") {
            const raw = init?.body;
            if (typeof raw !== "string") throw new Error("Expected JSON body");
            expect(raw).not.toContain(otp.issuer);
            expect(raw).not.toContain(otp.account);
            expect(raw).not.toContain(password);
            const { id, ciphertext, nonce } = JSON.parse(raw) as EncryptedEntry;
            encrypted = { id, ciphertext, nonce, revision: 1, updatedAt: 1 };
            return respond({
                entry: { id, revision: 1, updatedAt: 1 },
                vaultRevision: 1,
            });
        }
        if (url === "/api/v1/vault/entries/batch") {
            return respond({
                entries: encrypted ? [encrypted] : [],
                missing: [],
            });
        }
        throw new Error("Unexpected vault request");
    });
    vi.stubGlobal("fetch", fetch);
    setPendingPassword(password);
    await unlock();
    expect(isUnlocked()).toBe(true);
    const entry = await addEntry(otp);
    expect(entry.secret).toBe("MY======");
    lock();
    expect(isUnlocked()).toBe(false);
    expect(getEntries()).toEqual([]);
    await expect(unlock()).rejects.toThrow("Enter your password");
    await unlock(password);
    expect(getEntries()).toEqual([entry]);
});
