/**
 * Local mirror of the interface agreed with the Ente read-only data source
 * line. The canonical definition will live at
 * `web/apps/auth/src/services/auth-workers/contract.ts`; once that file lands,
 * replace this module with a re-export and keep the import paths unchanged.
 *
 * `ReadonlyEntryView` is the agreed shape plus the one display field the code
 * cards read (`tags`). It is optional here so a value typed exactly as the
 * agreed interface still satisfies this one; drop the optionality when the
 * canonical contract carries it too.
 *
 * @see docs/ui-notes.md
 */
export type EnteReadonlyState =
    | "disconnected"
    | "authenticating"
    | "syncing"
    | "ready"
    | "error"
    | "session-expired";

export interface EnteReadonlyStatus {
    state: EnteReadonlyState;
    sourceLabel: string;
    syncedCount: number;
    failedCount: number;
    deletedCount: number;
    lastSyncAt: number | null;
    errorMessage?: string;
}

export interface ReadonlyEntryView {
    id: string;
    issuer: string;
    account: string;
    type: "totp" | "hotp" | "steam";
    pinned: boolean;
    tags?: string[];
    readonly: true;
}

/**
 * The sync status widget is owned by the Ente read-only line. It is declared
 * here so this app's components can type the mount point before that file
 * exists; integration swaps in the real component with the same props.
 */
export type SyncStatusComponent = (props: {
    status: EnteReadonlyStatus;
}) => React.JSX.Element;
