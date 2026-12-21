import type { ExportEntry, ImportWrite } from "../../services/auth-workers/export/types";

/**
 * Writes an import plan into the KV vault.
 *
 * The writes themselves belong to the KV line: `createVaultEntry` and
 * `updateVaultEntry` in `services/auth-workers/vault/api` own the request shape,
 * the password handling and the encryption the Worker performs. This module only
 * translates the plan's writes into their inputs and counts what succeeded, so
 * there is one writer in the app rather than a second one that could disagree
 * about the document.
 *
 * Both modules are imported lazily: the export page renders on a branch where
 * the vault line may not have landed, and a static import would take the whole
 * page down instead of disabling one button.
 */
interface VaultApi {
    createVaultEntry: (input: unknown, password: string) => Promise<unknown>;
    updateVaultEntry: (id: string, input: unknown, password: string) => Promise<unknown>;
}

interface VaultSession {
    vaultPasswordForRequest: () => string | undefined;
}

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
    // The vault stores TOTP and HOTP only; a Steam entry is an OTP with its own
    // alphabet and is written as TOTP so the secret survives the round trip.
    type: entry.type == "steam" ? ("totp" as const) : entry.type,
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
    load: {
        api?: () => Promise<unknown>;
        session?: () => Promise<unknown>;
    } = {},
): Promise<ImportWriteResult> => {
    const api: VaultApi = (await (load.api?.() ??
        import("../../services/auth-workers/vault/api"))) as VaultApi;
    const session: VaultSession = (await (load.session?.() ??
        import("../../services/auth-workers/vault/vault-session"))) as VaultSession;
    const password = session.vaultPasswordForRequest();
    if (!password) throw new Error("Vault is locked");
    let created = 0;
    let updated = 0;
    for (const write of writes) {
        const input = toVaultInput(write.entry);
        try {
            if (write.action == "create") {
                await api.createVaultEntry(input, password);
                created += 1;
            } else {
                await api.updateVaultEntry(write.targetId, input, password);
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
