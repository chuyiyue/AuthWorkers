/** Compatible with vault/VaultEntry and the optional fields on legacy sync entries. */
export interface ExportEntry {
    id: string;
    sourceId?: string;
    syncTargetSourceId?: string;
    retiredEnteLinks?: {
        sourceId: string;
        entityId: string;
        version?: number;
        choice?: "keep" | "trash";
    }[];
    syncCopyOf?: string;
    issuer: string;
    account: string;
    secret: string;
    type: "totp" | "hotp" | "steam";
    digits: number;
    period: number;
    algorithm: "SHA1" | "SHA256" | "SHA512";
    counter?: number;
    tags?: string[];
    pinned?: boolean;
    note?: string;
    extra?: Record<string, unknown>;
    createdAt: number;
    updatedAt: number;
    syncWithEnte?: boolean;
    trashedAt?: number | null;
    enteEntityId?: string;
    syncState?: "synced" | "pending" | "conflict" | "local-only";
    lastSyncedAt?: number;
    origin?: "kv" | "ente";
    syncBase?: { kvUpdatedAt: number; kvRevision: number; enteVersion: number };
    enteDetach?: "keep" | "trash";
    enteTombstone?: boolean;
}

export type PlaintextFormat = "ente-text" | "json" | "otpauth" | "csv";

export interface ExportFile {
    content: string;
    filename: string;
    mimeType: string;
}

export const plaintextWarningKey = "authWorkers.export.plaintextWarning";

export interface BackupPayload {
    schemaVersion: 1;
    exportedAt: string;
    entries: unknown[];
}

export interface KdfParams {
    opsLimit: number;
    memLimit: number;
    salt: string;
}

export interface BackupEnvelope {
    format: "auth-workers-backup";
    version: 1;
    kdf: KdfParams & { algorithm: "argon2id" };
    cipher: { algorithm: "xchacha20-poly1305-ietf"; nonce: string };
    ciphertext: string;
}

export interface EnteEncryptedExport {
    version: 1;
    kdfParams: KdfParams;
    encryptedData: string;
    encryptionNonce: string;
}

export { createBackup, decryptBackup, maxBackupFileBytes } from "./backup";
export {
    createEnteEncryptedExport,
    decryptEnteEncryptedExport,
    parseEnteEncryptedExport,
    serializeEnteEncryptedExport,
} from "./ente-json";
export {
    applyImportPlan,
    buildImportPlan,
    MAX_IMPORT_ENTRIES,
    type ImportConflict,
    type ImportPlan,
    type ImportStrategy,
    type ImportWrite,
} from "./import-plan";
export { exportPlaintext } from "./plaintext";
export { RestorePasswordRequired, previewRestore } from "./restore";
export { createScopedBackup, type ScopedBackupFormat } from "./scoped-backup";
export {
    localSourceId,
    selectBackupEntries,
    type BackupScope,
} from "./sources";
export {
    downloadWebDavBackup,
    folderWebDavUrl,
    previewWebDavRestore,
    uploadWebDavBackup,
    type WebDavTarget,
} from "./webdav";
