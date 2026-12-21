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
    parseEnteEncryptedExport,
    previewRestore,
    RestorePasswordRequired,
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
