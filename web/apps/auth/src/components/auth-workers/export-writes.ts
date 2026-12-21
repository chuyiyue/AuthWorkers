import type {
    ExportEntry,
    ImportWrite,
} from "../../services/auth-workers/export/types";

import {
    addEntry,
    isUnlocked,
    updateEntry,
} from "../../services/auth-workers/vault/vault-session";

export interface ImportWriteResult {
    created: number;
    updated: number;
}

/**
 * The fields a vault write accepts. `ExportEntry` carries more than the vault
 * stores (sync bookkeeping, trash markers, retired Ente links); sending those
 * would be rejected by the vault's own validation, so they are dropped here
 * rather than being silently persisted as unknowns.
 */
export const toVaultInput = (entry: ExportEntry) => ({
    issuer: entry.issuer,
    account: entry.account,
    secret: entry.secret,
    type: entry.type,
    digits: entry.digits,
    algorithm: entry.algorithm,
    period: entry.period,
    ...(entry.counter !== undefined ? { counter: entry.counter } : {}),
    tags: entry.tags ?? [],
    note: entry.note ?? "",
    pinned: entry.pinned ?? false,
});

/**
 * Applies the writes in order. A failure stops the loop and is rethrown with the
 * count so far attached, because a partial import that reports "done" is the
 * one result a user cannot audit afterwards.
 */
export const writeImportPlan = async (
    writes: readonly ImportWrite[],
): Promise<ImportWriteResult> => {
    if (!isUnlocked()) throw new Error("Vault is locked");
    let created = 0;
    let updated = 0;
    for (const write of writes) {
        const input = toVaultInput(write.entry);
        try {
            if (write.action == "create") {
                await addEntry(input, []);
                created += 1;
            } else {
                await updateEntry(write.targetId, input);
                updated += 1;
            }
        } catch (error) {
            throw new Error(
                `Import stopped after ${created} created and ${updated} updated`,
                { cause: error },
            );
        }
    }
    return { created, updated };
};
