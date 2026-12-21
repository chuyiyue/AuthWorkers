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
    tags: string[];
    /** Disable editing and deletion for entries from this source. */
    readonly: true;
}
