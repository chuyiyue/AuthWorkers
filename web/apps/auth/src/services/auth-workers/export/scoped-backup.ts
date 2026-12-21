import { createBackup } from "./backup";
import { createEnteEncryptedExport } from "./ente-json";
import { exportPlaintext } from "./plaintext";
import {
    localSourceId,
    selectBackupEntries,
    type BackupScope,
} from "./sources";
import type { ExportEntry, PlaintextFormat } from "./types";

export type ScopedBackupFormat =
    | {
          format: PlaintextFormat;
          acknowledgePlaintext: boolean;
          acknowledgePartitionLoss?: true;
      }
    | { format: "authbackup"; password: string }
    | {
          format: "ente-encrypted";
          password: string;
          acknowledgePartitionLoss?: true;
      };

export async function createScopedBackup(
    entries: readonly ExportEntry[],
    scope: BackupScope,
    options: ScopedBackupFormat,
    now = new Date(),
) {
    const selected = selectBackupEntries(entries, scope);
    const portable = ["ente-text", "otpauth", "ente-encrypted"].includes(
        options.format,
    );
    if (
        portable &&
        selected.some(
            (entry) => (entry.sourceId ?? localSourceId) !== localSourceId,
        ) &&
        !(
            "acknowledgePartitionLoss" in options &&
            options.acknowledgePartitionLoss
        )
    ) {
        throw new Error(
            "This format drops source partitions. Confirm the loss or use JSON, CSV or .authbackup",
        );
    }
    if (
        options.format !== "authbackup" &&
        options.format !== "ente-encrypted" &&
        !options.acknowledgePlaintext
    ) {
        throw new Error(
            "Confirm that the backup will expose OTP secrets in plaintext",
        );
    }
    const file =
        options.format === "authbackup"
            ? await createBackup(selected, options.password, now)
            : options.format === "ente-encrypted"
              ? await createEnteEncryptedExport(selected, options.password, now)
              : exportPlaintext(selected, options.format, now);
    const sourceIds =
        scope.kind === "sources" ? [...new Set(scope.sourceIds)] : [];
    const source =
        scope.kind === "all"
            ? "all"
            : sourceIds.length > 1
              ? "multi-source"
              : sourceIds[0] === localSourceId
                ? "kv-local"
                : `ente-${sourceIds[0]}`;
    const filename = `auth-workers-${source}-${options.format}-${now.toISOString().replaceAll(":", "-")}-${globalThis.crypto.randomUUID().slice(0, 8)}${file.filename.slice(file.filename.lastIndexOf("."))}`;
    return { ...file, filename };
}
