import { describe, expect, it } from "vitest";
import { parseOtpAuthUri } from "../src/services/auth-workers/export/otp";
import {
    applyImportPlan,
    buildImportPlan,
    createBackup,
    createEnteEncryptedExport,
    decryptBackup,
    decryptEnteEncryptedExport,
    exportPlaintext,
    maxBackupFileBytes,
    localSourceId,
    parseEnteEncryptedExport,
    previewRestore,
    RestorePasswordRequired,
    selectBackupEntries,
    serializeEnteEncryptedExport,
    type BackupEnvelope,
    type ExportEntry,
} from "../src/services/auth-workers/export/types";

const entry: ExportEntry = {
    id: "fixture",
    issuer: " Example, Inc. ",
    account: "user:device",
    secret: "MZXW6===",
    type: "hotp",
    digits: 8,
    period: 30,
    counter: 23,
    algorithm: "SHA256",
    note: 'one,"two"\nthree',
    tags: ["test"],
    pinned: true,
    createdAt: 1,
    updatedAt: 2,
    syncWithEnte: false,
    trashedAt: 3,
    enteEntityId: "mapping",
    syncState: "local-only",
    lastSyncedAt: 2,
    origin: "kv",
    syncBase: { kvUpdatedAt: 2, kvRevision: 1, enteVersion: 1 },
    enteDetach: "keep",
    enteTombstone: true,
    extra: { uriParams: [["custom", "test"]] },
};
const date = new Date("2026-12-21T00:00:00.000Z");
const password = "  fixture password  ";
const selected = { ...entry, issuer: "Selected", id: "selected" };

describe("plaintext export", () => {
    it("exports the supplied selection and complete structured fields", () => {
        const file = exportPlaintext([selected], "json", date);
        expect(JSON.parse(file.content)).toEqual({
            format: "auth-workers-export",
            version: 1,
            exportedAt: date.toISOString(),
            entries: [selected],
        });
        expect(file.filename.endsWith(".json")).toBe(true);
        for (const format of ["csv", "otpauth", "ente-text"] as const) {
            const { content } = exportPlaintext([selected], format, date);
            expect(content.includes("Selected")).toBe(true);
            expect(content.includes("Example")).toBe(false);
        }
    });

    it("writes RFC 4180 cells and neutralizes spreadsheet formulas", () => {
        const { content } = exportPlaintext(
            [{ ...entry, account: "=1+2" }],
            "csv",
            date,
        );
        expect(
            content.startsWith(
                "issuer,account,secret,type,digits,period,algorithm,counter,tags,pinned,note,createdAt,updatedAt,",
            ),
        ).toBe(true);
        expect(content.includes('" Example, Inc. ",\'=1+2,')).toBe(true);
        expect(content.includes('"one,""two""\nthree"')).toBe(true);
        expect(content.includes(",false,3,mapping,local-only,")).toBe(true);
        expect(content.endsWith("\r\n")).toBe(true);
    });

    it("round-trips URI parameters and emits the Ente newline and trash marker", () => {
        for (const item of [
            entry,
            { ...entry, issuer: "", type: "totp", digits: 6, period: 45 },
            { ...entry, type: "steam", digits: 5, algorithm: "SHA1" },
        ] satisfies ExportEntry[]) {
            const { content } = exportPlaintext([item], "otpauth", date);
            const {
                issuer,
                account,
                type,
                algorithm,
                digits,
                period,
                secret,
                tags,
                pinned,
                note,
                extra,
            } = item;
            expect(parseOtpAuthUri(content)).toEqual({
                issuer,
                account,
                type,
                algorithm,
                digits,
                period,
                secret,
                tags,
                pinned,
                note,
                extra,
                ...(type === "hotp" ? { counter: item.counter } : {}),
            });
        }
        const { content } = exportPlaintext([entry], "ente-text", date);
        expect(content.endsWith("\n")).toBe(true);
        expect(content.includes(",")).toBe(false);
        const params = new URL(content.trim()).searchParams;
        expect(JSON.parse(params.get("codeDisplay")!)).toMatchObject({
            trashed: true,
        });
    });
});

describe("independent backup", () => {
    it("authenticates payloads and rejects tampering, oversized input and out-of-bounds KDF values", async () => {
        const { content, filename } = await createBackup(
            [entry],
            password,
            date,
        );
        expect(filename.endsWith(".authbackup")).toBe(true);
        expect(await decryptBackup(content, password)).toEqual({
            schemaVersion: 1,
            exportedAt: date.toISOString(),
            entries: [entry],
        });
        await expect(decryptBackup(content, password.trim())).rejects.toThrow(
            "Incorrect backup password",
        );
        const envelope = JSON.parse(content) as BackupEnvelope;
        const tampered = (value: object) =>
            decryptBackup(JSON.stringify({ ...envelope, ...value }), password);
        const flip = (encoded: string) =>
            (encoded.startsWith("A") ? "B" : "A") + encoded.slice(1);
        await expect(
            tampered({ ciphertext: flip(envelope.ciphertext) }),
        ).rejects.toThrow("damaged");
        await expect(
            tampered({
                cipher: {
                    ...envelope.cipher,
                    nonce: flip(envelope.cipher.nonce),
                },
            }),
        ).rejects.toThrow("damaged");
        await expect(
            tampered({ kdf: { ...envelope.kdf, opsLimit: 2 } }),
        ).rejects.toThrow("damaged");
        await expect(tampered({ version: 2 })).rejects.toThrow("unsupported");
        await expect(
            tampered({ kdf: { ...envelope.kdf, memLimit: 2 ** 31 } }),
        ).rejects.toThrow("bounds");
        await expect(
            tampered({ kdf: { ...envelope.kdf, opsLimit: 1 } }),
        ).rejects.toThrow("bounds");
        await expect(
            decryptBackup(" ".repeat(maxBackupFileBytes + 1), password),
        ).rejects.toThrow("file limit");
    });
});

describe("restore", () => {
    it("classifies mixed entries and requires an overwrite decision", () => {
        const duplicate = {
            ...entry,
            issuer: "example,   inc.",
            account: " USER:DEVICE ",
            secret: "mzxw6",
        };
        const conflict = { ...duplicate, secret: "MY", id: "other" };
        const bad = [
            { secret: "MZ" },
            { digits: 7 },
            { algorithm: "SHA999" },
            { period: 0 },
            { type: "unknown" },
            { counter: -1 },
            { syncWithEnte: "false" },
            { trashedAt: -1 },
            { enteEntityId: 3 },
        ];
        const plan = buildImportPlan(
            [
                selected,
                duplicate,
                conflict,
                ...bad.map((patch) => ({ ...entry, ...patch })),
            ],
            [entry],
        );
        expect(plan.additions).toHaveLength(1);
        expect(plan.duplicates).toHaveLength(1);
        expect(plan.conflicts).toHaveLength(1);
        expect(plan.invalid).toHaveLength(bad.length);
        expect(plan.invalid.every(({ reason }) => reason.length > 0)).toBe(
            true,
        );
        expect(applyImportPlan(plan, "skip")).toEqual([
            { action: "create", entry: selected },
        ]);
        expect(applyImportPlan(plan, "overwrite")).toEqual([
            { action: "create", entry: selected },
            {
                action: "update",
                targetId: entry.id,
                entry: { ...conflict, id: entry.id, secret: "MY======" },
            },
        ]);
    });

    it("coalesces repeated restores and leaves ambiguous existing targets unresolved", () => {
        const other = { ...entry, id: "other", secret: "MY======" };
        const batch = buildImportPlan([entry, other, other], []);
        expect(batch.duplicates).toHaveLength(1);
        expect(applyImportPlan(batch, "overwrite")).toEqual([
            { action: "create", entry: other },
        ]);
        const ambiguous = buildImportPlan(
            [other],
            [entry, { ...entry, id: "second" }],
        );
        expect(ambiguous.conflicts[0]?.existingIds).toEqual([
            "fixture",
            "second",
        ]);
        expect(applyImportPlan(ambiguous, "overwrite")).toEqual([]);
    });
});

describe("Ente v1 JSON", () => {
    it("round-trips the documented fields and decrypts mobile-style text", async () => {
        const { content } = await createEnteEncryptedExport(
            [entry],
            password,
            date,
        );
        const envelope = parseEnteEncryptedExport(content);
        expect(Object.keys(envelope).sort()).toEqual([
            "encryptedData",
            "encryptionNonce",
            "kdfParams",
            "version",
        ]);
        expect(Object.keys(envelope.kdfParams).sort()).toEqual([
            "memLimit",
            "opsLimit",
            "salt",
        ]);
        expect(
            parseEnteEncryptedExport(serializeEnteEncryptedExport(envelope)),
        ).toEqual(envelope);
        expect(await decryptEnteEncryptedExport(content, password)).toBe(
            exportPlaintext([entry], "ente-text", date).content,
        );
        await expect(previewRestore(content, [])).rejects.toBeInstanceOf(
            RestorePasswordRequired,
        );
        const preview = await previewRestore(content, [], { password, now: 7 });
        expect(preview).toMatchObject({
            format: "ente-encrypted",
            experimental: true,
        });
        expect(preview.plan.additions[0]?.entry).toMatchObject({
            sourceId: "kv",
            type: "hotp",
            counter: 23,
            trashedAt: 7,
        });
    }, 20_000);
});

/**
 * The backup and restore model, as the brief states it: a backup takes only the
 * sources the user chose, a restore reads the file's own format and source and
 * writes into the source the user chose, and a conflict is never overwritten
 * silently. The fixture is synthetic — two partitions and one colliding code —
 * so the assertions are about the model, not about a real account.
 */
describe("backup and restore model", () => {
    // A bound Ente source: any v4 UUID is a valid partition id.
    const enteSourceId = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
    const vaultEntry: ExportEntry = {
        ...entry,
        id: "vault-1",
        issuer: "Vault code",
        sourceId: undefined,
        trashedAt: undefined,
    };
    const enteEntry: ExportEntry = {
        ...entry,
        id: "ente-1",
        issuer: "Ente code",
        sourceId: enteSourceId,
        trashedAt: undefined,
    };
    const library = [vaultEntry, enteEntry];

    it("a scoped backup takes only the sources that were chosen", async () => {
        // Choosing the Ente source alone: the vault code is not in the file.
        const chosen = selectBackupEntries(library, {
            kind: "sources",
            sourceIds: [enteSourceId],
        });
        expect(chosen.map((row) => row.issuer)).toEqual(["Ente code"]);
        const file = await createBackup(chosen, password, date);
        const opened = await decryptBackup(file.content, password);
        expect(
            (opened.entries as ExportEntry[]).map((row) => row.issuer),
        ).toEqual(["Ente code"]);

        // Choosing everything: both partitions travel.
        const all = selectBackupEntries(library, { kind: "all" });
        expect(all).toHaveLength(2);

        // An empty or invalid choice is refused, not silently widened to all.
        expect(() =>
            selectBackupEntries(library, { kind: "sources", sourceIds: [] }),
        ).toThrow();
        expect(() =>
            selectBackupEntries(library, {
                kind: "sources",
                sourceIds: ["not-a-source"],
            }),
        ).toThrow();
    });

    it("an import is recognised and written into the chosen source", async () => {
        // A `.authbackup` written from the Ente partition, read back with no
        // destination: the file's own source is kept.
        const file = await createBackup(
            [enteEntry],
            password,
            date,
        );
        const recognised = await previewRestore(file.content, [], {
            password,
        });
        expect(recognised.format).toBe("authbackup");
        expect(recognised.plan.additions[0]?.entry.sourceId).toBe(enteSourceId);

        // The same file with the vault chosen as destination: every addition
        // lands in the vault partition, because that is where the user said to
        // put it.
        const redirected = await previewRestore(file.content, [], {
            password,
            destinationSourceId: localSourceId,
        });
        expect(redirected.plan.additions[0]?.entry.sourceId).toBe(
            localSourceId,
        );

        // An invalid destination is refused before anything is planned.
        await expect(
            previewRestore(file.content, [], {
                password,
                destinationSourceId: "nope",
            }),
        ).rejects.toThrow();
    });

    it("recognises a portable plaintext file and a sealed container apart", async () => {
        const plaintext = exportPlaintext([vaultEntry], "json", date);
        const fromJson = await previewRestore(plaintext.content, []);
        expect(fromJson.format).toBe("json");
        // Portable formats drop the partition, so a plaintext import lands in
        // the destination the caller names, defaulting to the vault.
        expect(fromJson.plan.additions[0]?.entry.sourceId).toBe(localSourceId);

        const sealed = await createBackup([vaultEntry], password, date);
        const fromBackup = await previewRestore(sealed.content, [], {
            password,
        });
        expect(fromBackup.format).toBe("authbackup");
    });

    it("a conflict is skipped by default and overwritten only when asked", async () => {
        // The existing code and the incoming one share an issuer and account
        // but carry different secrets, which is what the planner calls a
        // conflict; the same secret would be a duplicate and be dropped.
        const existing: ExportEntry = {
            ...vaultEntry,
            id: "existing-1",
            secret: "JBSWY3DPEHPK3PXP",
        };
        const incoming = await createBackup(
            [{ ...vaultEntry, id: "incoming-1", secret: "KRSXG5DSNFXGO===" }],
            password,
            date,
        );
        const { plan } = await previewRestore(incoming.content, [existing], {
            password,
        });
        expect(plan.conflicts).toHaveLength(1);
        // It is one row, so it is the conflict and not also an addition.
        expect(plan.additions).toHaveLength(0);

        // Skip: the conflict produces no write at all — nothing is overwritten
        // without the user saying so.
        const skipped = applyImportPlan(plan, "skip");
        expect(skipped.some((write) => write.action == "update")).toBe(false);

        // Overwrite: the one conflict becomes one update against the existing
        // id, never a second copy.
        const overwritten = applyImportPlan(plan, "overwrite");
        const updates = overwritten.filter((write) => write.action == "update");
        expect(updates).toHaveLength(1);
        expect(updates[0]).toMatchObject({ targetId: "existing-1" });
    });
});
