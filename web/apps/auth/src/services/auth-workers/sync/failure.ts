export type SyncFailure =
    | { kind: "http"; status: number }
    | { kind: "network" | "decrypt" | "response" | "vault" | "cursor" };

export class EnteReadError extends Error {
    constructor(readonly failure: SyncFailure) {
        super(failure.kind);
    }
}
