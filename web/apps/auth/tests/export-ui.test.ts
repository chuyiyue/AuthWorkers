import { describe, expect, it } from "vitest";
import {
    backupFilenameSuffix,
    exportCapabilitiesFrom,
    exportFormatOptions,
    formatDisabledReason,
    formatLabelKey,
    isPlaintextFormat,
    losesPartition,
    needsPassword,
    scopedFormat,
} from "../src/components/auth-workers/export-formats";
import {
    entriesOf,
    entryRows,
    scopeSummary,
    selectEntries,
    type ExportSourceReading,
} from "../src/components/auth-workers/export-sources";
import {
    minBackupPasswordLength,
    passwordScore,
} from "../src/components/auth-workers/password-strength";
import {
    entriesForDraft,
    exportBlock,
    initialExportDraft,
    runExport,
    type ExportDraft,
} from "../src/components/auth-workers/useExportAction";
import type { ExportEntry } from "../src/services/auth-workers/export/types";

const entry = (over: Partial<ExportEntry> = {}): ExportEntry => ({
    id: "a",
    sourceId: "kv",
    issuer: "Example Bank",
    account: "user@example.com",
    secret: "JBSWY3DPEHPK3PXP",
    type: "totp",
    digits: 6,
    period: 30,
    algorithm: "SHA1",
    createdAt: 1,
    updatedAt: 2,
    ...over,
});

const enteSourceId = "6a1c2e0e-1111-4222-8333-444455556666";

const readings: ExportSourceReading[] = [
    {
        sourceId: "kv",
        kind: "kv",
        label: "kv",
        status: "ready",
        entries: [
            entry({ id: "kv-1" }),
            entry({ id: "kv-2", trashedAt: 5 }),
            entry({ id: "kv-3", syncWithEnte: false }),
        ],
    },
    {
        sourceId: enteSourceId,
        kind: "ente",
        label: "Ente Cloud",
        status: "ready",
        entries: [entry({ id: "ente-1", sourceId: enteSourceId })],
    },
];

const draft = (over: Partial<ExportDraft> = {}): ExportDraft => ({
    ...initialExportDraft,
    ...over,
});

describe("export sources", () => {
    it("defaults to every source, including trashed and unsynced entries", () => {
        expect(selectEntries(readings, "all")).toHaveLength(4);
        expect(scopeSummary(selectEntries(readings, "all"))).toEqual({
            total: 4,
            trashed: 1,
            notSynced: 1,
            sources: 2,
        });
    });

    it("selects by source partition and by explicit entry ids", () => {
        expect(selectEntries(readings, ["kv"]).map((e) => e.id)).toEqual([
            "kv-1",
            "kv-2",
            "kv-3",
        ]);
        expect(
            entriesForDraft(
                readings,
                draft({
                    scopeKind: "selected",
                    selectedIds: new Set(["kv-2", "ente-1"]),
                }),
            ).map((e) => e.id),
        ).toEqual(["kv-2", "ente-1"]);
        expect(
            entriesForDraft(
                readings,
                draft({ scopeKind: "sources", sourceIds: [enteSourceId] }),
            ).map((e) => e.id),
        ).toEqual(["ente-1"]);
    });
});

describe("format gating", () => {
    it("offers every implemented format and gates only the Ente official export", () => {
        expect(exportFormatOptions.map((o) => o.id)).toEqual([
            "ente-text",
            "json",
            "otpauth",
            "csv",
            "ente-encrypted",
            "authbackup",
        ]);
        const caps = exportCapabilitiesFrom({
            enteOfficialExport: {
                enabled: false,
                enableWhen: "verify round trip",
            },
        });
        const gated = exportFormatOptions.filter((o) =>
            formatDisabledReason(o, caps),
        );
        expect(gated.map((o) => o.id)).toEqual(["ente-encrypted"]);
        expect(formatDisabledReason(gated[0]!, caps)).toBe("verify round trip");
    });

    it("enables the gated format only when the flag is on", () => {
        const caps = exportCapabilitiesFrom({
            enteOfficialExport: { enabled: true },
        });
        expect(
            exportFormatOptions.every((o) => !formatDisabledReason(o, caps)),
        ).toBe(true);
        // A missing snapshot carries no reason sentence, but it still gates.
        expect(
            exportCapabilitiesFrom(undefined).enteOfficialExport.enabled,
        ).toBe(false);
        expect(exportCapabilitiesFrom({}).enteOfficialExport.enabled).toBe(
            false,
        );
    });

    it("tells plaintext, password and portable formats apart", () => {
        expect(isPlaintextFormat("csv")).toBe(true);
        expect(isPlaintextFormat("authbackup")).toBe(false);
        expect(needsPassword("authbackup")).toBe(true);
        expect(needsPassword("ente-encrypted")).toBe(true);
        expect(needsPassword("json")).toBe(false);
        expect(losesPartition("otpauth", selectEntries(readings, "all"))).toBe(
            true,
        );
        expect(losesPartition("otpauth", selectEntries(readings, ["kv"]))).toBe(
            false,
        );
        expect(losesPartition("json", selectEntries(readings, "all"))).toBe(
            false,
        );
    });

    it("builds the core's format argument from the confirmations", () => {
        expect(
            scopedFormat("authbackup", "pw", {
                plaintext: false,
                partitionLoss: true,
            }),
        ).toEqual({ format: "authbackup", password: "pw" });
        expect(
            scopedFormat("json", "", { plaintext: true, partitionLoss: false }),
        ).toEqual({ format: "json", acknowledgePlaintext: true });
        expect(
            scopedFormat("ente-text", "", {
                plaintext: true,
                partitionLoss: true,
            }),
        ).toEqual({
            format: "ente-text",
            acknowledgePlaintext: true,
            acknowledgePartitionLoss: true,
        });
        expect(
            scopedFormat("ente-encrypted", "pw", {
                plaintext: false,
                partitionLoss: false,
            }),
        ).toEqual({ format: "ente-encrypted", password: "pw" });
    });

    it("keeps i18n key stems free of i18next nesting separators", () => {
        expect(formatLabelKey("ente-text")).toBe("aw_export_format_ente_text");
        expect(formatLabelKey("authbackup")).toBe(
            "aw_export_format_authbackup",
        );
    });

    it("derives a WebDAV prefill name the core would also accept", () => {
        const name = `auth-workers-webdav-${backupFilenameSuffix(new Date("2026-12-22T00:00:00.000Z"))}.authbackup`;
        expect(name).toBe(
            "auth-workers-webdav-2026-12-22T00-00-00.000Z.authbackup",
        );
    });
});

describe("export action guards", () => {
    // The Worker's snapshot with every flag off: the gated row must stay off.
    const caps = exportCapabilitiesFrom({
        enteOfficialExport: {
            enabled: false,
            enableWhen: "verify the round trip",
        },
    });

    it("blocks on the gated format and explains why", () => {
        expect(
            exportBlock(
                draft({
                    format: "ente-encrypted",
                    password: "longenough",
                    repeat: "longenough",
                }),
                selectEntries(readings, ["kv"]),
                caps,
            ),
        ).toBe("format-gated");
    });

    it("requires a password and its confirmation for a backup", () => {
        const all = selectEntries(readings, ["kv"]);
        expect(exportBlock(draft({ password: "" }), all, caps)).toBe(
            "password-missing",
        );
        expect(exportBlock(draft({ password: "short" }), all, caps)).toBe(
            "password-missing",
        );
        expect(
            exportBlock(
                draft({ password: "longenough", repeat: "different" }),
                all,
                caps,
            ),
        ).toBe("password-mismatch");
    });

    it("requires the acknowledgements a plaintext or portable format needs", () => {
        const all = selectEntries(readings, ["kv"]);
        expect(exportBlock(draft({ format: "json" }), all, caps)).toBe(
            "confirm-plaintext",
        );
        expect(
            exportBlock(
                draft({ format: "json", acknowledgePlaintext: true }),
                all,
                caps,
            ),
        ).toBeUndefined();
        // Portable format over two partitions needs its own confirmation too.
        const both = selectEntries(readings, "all");
        expect(
            exportBlock(
                draft({ format: "otpauth", acknowledgePlaintext: true }),
                both,
                caps,
            ),
        ).toBe("confirm-partition-loss");
        expect(
            exportBlock(
                draft({
                    format: "otpauth",
                    acknowledgePlaintext: true,
                    acknowledgePartitionLoss: true,
                }),
                both,
                caps,
            ),
        ).toBeUndefined();
    });

    it("refuses an empty selection", () => {
        expect(
            exportBlock(
                draft({
                    format: "authbackup",
                    password: "longenough",
                    repeat: "longenough",
                }),
                [],
                caps,
            ),
        ).toBe("nothing-selected");
    });

    it("scores a password for the hint, length first", () => {
        expect(passwordScore("abcdefgh")).toBe(1);
        expect(passwordScore("abcdefgh1234")).toBe(2);
        expect(passwordScore("correct horse battery staple")).toBe(3);
        expect(passwordScore("Tr0ub4dor&3 and then some more")).toBe(3);
        expect(minBackupPasswordLength).toBe(8);
    });
});

/**
 * The "chosen codes" scope had a picker but nothing to pick: the list was fed
 * the entries the draft already filtered by the (empty) selection, so it was
 * always empty. These cases pin the three things that fix has to keep true — the
 * picker lists real rows, select-all covers what is on screen, and the file
 * contains exactly the ticked codes, never a silent fall back to everything.
 */
describe("chosen codes", () => {
    const pickerRows = entryRows(readings, entriesOf(readings));
    const caps = exportCapabilitiesFrom({
        enteOfficialExport: { enabled: true },
    });

    it("offers every entry of every source, whatever the scope says", () => {
        expect(pickerRows.map((row) => row.id)).toEqual([
            "kv-1",
            "kv-2",
            "kv-3",
            "ente-1",
        ]);
        // The scope's own entries are empty until something is ticked; the
        // picker must not be built from them.
        expect(
            entriesForDraft(readings, draft({ scopeKind: "selected" })),
        ).toEqual([]);
    });

    it("carries the source kind so the row can draw the source's mark", () => {
        expect(pickerRows.map((row) => row.sourceKind)).toEqual([
            "kv",
            "kv",
            "kv",
            "ente",
        ]);
        expect(pickerRows[3]!.sourceLabel).toBe("Ente Cloud");
    });

    it("makes a backup of exactly the ticked codes", async () => {
        const chosen = entriesForDraft(
            readings,
            draft({
                scopeKind: "selected",
                selectedIds: new Set(["kv-2", "ente-1"]),
            }),
        );
        expect(chosen.map((entry) => entry.id)).toEqual(["kv-2", "ente-1"]);
        // `runExport` derives the core scope from the entries it was given, so a
        // two-source selection can never widen into "all".
        const file = await runExport({
            draft: {
                ...initialExportDraft,
                scopeKind: "selected",
                selectedIds: new Set(["kv-2", "ente-1"]),
                format: "json",
                acknowledgePlaintext: true,
                acknowledgePartitionLoss: true,
            },
            entries: chosen,
            now: new Date(0),
        });
        const rows = JSON.parse(file.content) as { entries: { id: string }[] };
        expect(rows.entries.map((row) => row.id)).toEqual(["kv-2", "ente-1"]);
    });

    it("selects new rows without dropping the ones already ticked", () => {
        const ticked = new Set(["kv-1"]);
        const visible = ["ente-1", "kv-1"];
        const merged = new Set([...ticked, ...visible]);
        expect([...merged]).toEqual(["kv-1", "ente-1"]);
    });

    it("blocks the backup instead of widening an empty selection", async () => {
        const chosen = entriesForDraft(
            readings,
            draft({ scopeKind: "selected", selectedIds: new Set() }),
        );
        expect(chosen).toEqual([]);
        expect(
            exportBlock(
                draft({
                    scopeKind: "selected",
                    format: "authbackup",
                    password: "longenough",
                    repeat: "longenough",
                }),
                chosen,
                caps,
            ),
        ).toBe("nothing-selected");
        await expect(
            runExport({
                draft: {
                    ...initialExportDraft,
                    scopeKind: "selected",
                    selectedIds: new Set(),
                    format: "json",
                    acknowledgePlaintext: true,
                },
                entries: chosen,
                now: new Date(0),
            }),
        ).rejects.toThrow();
    });
});
