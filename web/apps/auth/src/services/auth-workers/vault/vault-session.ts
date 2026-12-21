import {
    createVaultEnvelope,
    decryptEntry,
    encryptEntry,
    unwrapVaultKey,
} from "./crypto";
import { normalizeOtp } from "./otp";
import { MAX_BATCH, type VaultEntry, type VaultOtp } from "./types";
import { vaultApi } from "./vault-api";

interface UnlockedVault {
    key: Uint8Array;
    vaultId: string;
    entries: Map<string, { entry: VaultEntry; revision: number }>;
}

let active: UnlockedVault | undefined;
let pendingPassword: string | undefined;
let generation = 0;
let mutating = false;

export const setPendingPassword = (password: string | undefined) => {
    pendingPassword = password;
};

export function lock() {
    generation++;
    pendingPassword = undefined;
    active?.key.fill(0);
    active?.entries.clear();
    active = undefined;
}

// Metadata editing uses the administrator session, even while the vault is locked.
export const updateMetadata = vaultApi.updateMetadata;

export const isUnlocked = () => active !== undefined;
export const getEntries = (): VaultEntry[] =>
    [...(active?.entries.values() ?? [])].map(({ entry }) =>
        structuredClone(entry),
    );

async function load(
    vault: UnlockedVault,
    snapshot: Awaited<ReturnType<typeof vaultApi.get>>,
    check: () => void,
) {
    const entries: UnlockedVault["entries"] = new Map();
    for (
        let offset = 0;
        offset < snapshot.index.entries.length;
        offset += MAX_BATCH
    ) {
        const page = snapshot.index.entries.slice(offset, offset + MAX_BATCH);
        const batch = await vaultApi.batch(page.map(({ id }) => id));
        check();
        const byId = new Map(batch.entries.map((entry) => [entry.id, entry]));
        for (const metadata of page) {
            const entry = byId.get(metadata.id);
            if (entry?.revision !== metadata.revision) {
                throw new Error("Vault changed while loading. Try again.");
            }
            const decrypted = await decryptEntry(
                entry,
                vault.vaultId,
                vault.key,
            );
            check();
            entries.set(entry.id, {
                entry: decrypted,
                revision: entry.revision,
            });
        }
    }
    return entries;
}

export async function unlock(password = pendingPassword) {
    lock();
    if (!password) throw new Error("Enter your password to unlock the vault");
    const attempt = generation;
    const snapshot = await vaultApi.get();
    const key = await unwrapVaultKey(password, snapshot.envelope);
    const vault: UnlockedVault = {
        key,
        vaultId: snapshot.envelope.vaultId,
        entries: new Map(),
    };
    const check = () => {
        if (attempt !== generation)
            throw new Error("Vault unlock was cancelled");
    };
    try {
        check();
        vault.entries = await load(vault, snapshot, check);
        check();
        active = vault;
    } catch (error) {
        key.fill(0);
        throw error;
    }
}

export async function initialize(password = pendingPassword) {
    lock();
    if (!password)
        throw new Error("Enter your password to initialize the vault");
    const attempt = generation;
    const envelope = await createVaultEnvelope(password);
    if (attempt !== generation)
        throw new Error("Vault initialization was cancelled");
    await vaultApi.init(envelope);
    if (attempt !== generation)
        throw new Error("Vault initialization was cancelled");
    await unlock(password);
}

async function change<T>(
    operation: (vault: UnlockedVault) => Promise<T>,
): Promise<T> {
    const vault = active;
    if (!vault) throw new Error("Unlock the vault first");
    if (mutating) throw new Error("A vault operation is already in progress");
    mutating = true;
    try {
        const result = await operation(vault);
        assertActive(vault);
        return result;
    } finally {
        mutating = false;
    }
}

function assertActive(vault: UnlockedVault) {
    if (active !== vault) throw new Error("Vault is locked");
}

export const refreshEntries = () =>
    change(async (vault) => {
        const snapshot = await vaultApi.get();
        if (snapshot.envelope.vaultId !== vault.vaultId) {
            lock();
            throw new Error("Vault identity changed. Unlock again.");
        }
        const entries = await load(vault, snapshot, () => assertActive(vault));
        assertActive(vault);
        vault.entries = entries;
    });

export const addEntry = (otp: VaultOtp) =>
    change(async (vault) => {
        const now = Date.now();
        const entry: VaultEntry = {
            ...normalizeOtp(structuredClone(otp)),
            id: crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
        };
        const box = await encryptEntry(entry, vault.vaultId, 1, vault.key);
        assertActive(vault);
        const {
            entry: { revision },
        } = await vaultApi.create(entry.id, box);
        assertActive(vault);
        vault.entries.set(entry.id, { entry, revision });
        return structuredClone(entry);
    });

export const updateEntry = (id: string, otp: VaultOtp) =>
    change(async (vault) => {
        const current = vault.entries.get(id);
        if (!current) throw new Error("Vault entry not found");
        const entry = {
            ...current.entry,
            ...normalizeOtp(structuredClone(otp)),
            id,
            updatedAt: Date.now(),
        };
        if (entry.type !== "hotp") delete entry.counter;
        const box = await encryptEntry(
            entry,
            vault.vaultId,
            current.revision + 1,
            vault.key,
        );
        assertActive(vault);
        const {
            entry: { revision },
        } = await vaultApi.update(id, box, current.revision);
        assertActive(vault);
        vault.entries.set(id, { entry, revision });
        return structuredClone(entry);
    });

export const deleteEntry = (id: string) =>
    change(async (vault) => {
        const current = vault.entries.get(id);
        if (!current) throw new Error("Vault entry not found");
        await vaultApi.remove(id, current.revision);
        assertActive(vault);
        vault.entries.delete(id);
    });
