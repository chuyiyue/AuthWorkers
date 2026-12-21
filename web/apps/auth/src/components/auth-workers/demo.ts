import type { EnteReadonlyStatus, ReadonlyEntryView } from "./contract";

/**
 * Synthetic data for the v0.1 UI skeleton.
 *
 * Nothing here is real: no Ente session is read, no secret is generated. The
 * shapes are the ones the read-only data source line will supply, so the
 * integration step only has to replace the import with real state. Every
 * screen that renders these values also renders a "sample data" note, so a
 * reader never mistakes them for a connected account.
 */
export const demoReadonlyStatus: EnteReadonlyStatus = {
    state: "ready",
    sourceLabel: "Ente Cloud",
    syncedCount: 3,
    failedCount: 0,
    deletedCount: 0,
    // Fixed instant so the rendered page is stable between builds.
    lastSyncAt: 1_766_000_000_000,
};

/** A second shape, used by the data source screen to show the busy state. */
export const demoSyncingStatus: EnteReadonlyStatus = {
    ...demoReadonlyStatus,
    state: "syncing",
    syncedCount: 2,
    lastSyncAt: null,
};

/**
 * Sample entries for the main grid. Secrets are placeholders and never leave
 * this module, and the codes they produce are display-only.
 */
export const demoReadonlyEntries: ReadonlyEntryView[] = [
    {
        id: "demo-1",
        issuer: "Example Bank",
        account: "demo.user@example.com",
        type: "totp",
        pinned: true,
        tags: ["finance"],
        readonly: true,
    },
    {
        id: "demo-2",
        issuer: "Example Host",
        account: "ops@example.com",
        type: "totp",
        pinned: false,
        tags: ["work", "infra"],
        readonly: true,
    },
    {
        id: "demo-3",
        issuer: "Example Mail",
        account: "demo.user@example.com",
        type: "hotp",
        pinned: false,
        tags: [],
        readonly: true,
    },
];

/** Fixed secret used by the sample cards; not a real credential. */
export const demoSecret = "JBSWY3DPEHPK3PXP";
