import { useCallback, useEffect, useMemo, useState } from "react";
import { loadExportCapabilities, type ExportCapabilities } from "./export-formats";
import type { EntryRowModel } from "./ExportControls";
import {
    entriesOf,
    entryRows,
    readSources,
    scopeSummary,
    type ExportSourceReading,
} from "./export-sources";
import {
    entriesForDraft,
    exportBlock,
    exportBlockMessage,
    initialExportDraft,
    useExportAction,
    type ExportDraft,
    type ExportActionState,
} from "./useExportAction";

/**
 * What the export and cloud sync screens both read: the sources, the draft and
 * the export run.
 *
 * The backup form and the WebDAV upload send the same file, so they read it
 * from the same place. Two screens each calling `readSources` would let one of
 * them upload a set the other never showed; the draft is therefore owned here
 * and handed to whichever screen is mounted.
 */
export interface ExportWorkspace {
    readings: readonly ExportSourceReading[];
    reading: boolean;
    capabilities: ExportCapabilities;
    draft: ExportDraft;
    patch: (next: Partial<ExportDraft>) => void;
    entries: ReturnType<typeof entriesForDraft>;
    /**
     * Every row the "chosen codes" picker may offer: all sources, all entries,
     * regardless of the scope in the draft. The picker must list the vault even
     * while nothing is ticked yet, so it cannot read `entries` — under that
     * scope `entries` is already filtered by the (still empty) selection.
     */
    entryRows: EntryRowModel[];
    summary: ReturnType<typeof scopeSummary>;
    refresh: () => Promise<void>;
    block: string | undefined;
    action: ExportActionState;
}

export const useExportWorkspace = (): ExportWorkspace => {
    const [readings, setReadings] = useState<readonly ExportSourceReading[]>([]);
    const [reading, setReading] = useState(true);
    const [capabilities, setCapabilities] = useState<ExportCapabilities>({
        enteOfficialExport: { enabled: false },
    });
    const [draft, setDraft] = useState<ExportDraft>(initialExportDraft);

    const entries = useMemo(
        () => entriesForDraft(readings, draft),
        [readings, draft],
    );
    const summary = useMemo(() => scopeSummary(entries), [entries]);
    const entryChoices = useMemo(
        () => entryRows(readings, entriesOf(readings)),
        [readings],
    );

    const patch = useCallback(
        (next: Partial<ExportDraft>) =>
            setDraft((current) => ({ ...current, ...next })),
        [],
    );

    const refresh = useCallback(async () => {
        setReading(true);
        try {
            setReadings(await readSources());
        } finally {
            setReading(false);
        }
    }, []);

    useEffect(() => {
        void refresh();
        void loadExportCapabilities().then(setCapabilities);
    }, [refresh]);

    const block = exportBlock(draft, entries, capabilities);
    const action = useExportAction({ draft, entries });

    return {
        readings,
        reading,
        capabilities,
        draft,
        patch,
        entries,
        entryRows: entryChoices,
        summary,
        refresh,
        block: block ? exportBlockMessage(block) : undefined,
        action,
    };
};
