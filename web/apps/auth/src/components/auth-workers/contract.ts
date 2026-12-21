/**
 * Canonical contract lives in services/auth-workers/contract.ts (Ente
 * read-only line). Re-exported here so UI import paths stay unchanged.
 */
export type {
    EnteReadonlyState,
    EnteReadonlyStatus,
    ReadonlyEntryView,
} from "../../services/auth-workers/contract";
import type { EnteReadonlyStatus } from "../../services/auth-workers/contract";

export type SyncStatusComponent = (props: {
    status: EnteReadonlyStatus;
}) => React.JSX.Element;
