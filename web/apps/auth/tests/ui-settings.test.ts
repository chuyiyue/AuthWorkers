import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createVaultEnvelope } from "../src/services/auth-workers/vault/crypto";
import type { CipherBox } from "../src/services/auth-workers/vault/types";
import {
    decryptSettings,
    encryptSettings,
    normalizeSettings,
} from "../src/services/auth-workers/vault/ui-settings";
import {
    getSettings,
    lock,
    saveSettings,
    unlock,
} from "../src/services/auth-workers/vault/vault-session";

/**
 * Opening the vault reads the session, which touches `window` and `document`;
 * this suite only exercises the settings round-trip, so the two are stubbed per
 * test rather than mounted. `afterEach` unstubs everything, so the stub has to
 * be reinstalled for each test.
 */
beforeEach(() => {
    vi.stubGlobal("window", {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { visibilityState: "visible" });
});

const key = new Uint8Array(32);
const vaultId = crypto.randomUUID();
/** What `GET /vault/key` hands over; the settings suite never uses the bytes. */
const handed = { vaultId, key: btoa(String.fromCharCode(...key)) };

afterEach(() => {
    lock();
    vi.unstubAllGlobals();
});

test("settings ciphertext authenticates the vault and round-trips", async () => {
    const box = await encryptSettings(
        { locale: "zh-CN", sourceLabels: { ente: { name: "Work" } } },
        vaultId,
        key,
    );
    expect(JSON.stringify(box)).not.toContain("zh-CN");
    await expect(decryptSettings(box, vaultId, key)).resolves.toEqual({
        locale: "zh-CN",
        sourceLabels: { ente: { name: "Work" } },
    });
    await expect(
        decryptSettings(box, crypto.randomUUID(), key),
    ).rejects.toThrow();
});

test("normalizes what it reads, dropping fields this build does not know", () => {
    expect(
        normalizeSettings({
            locale: "en-US",
            sourceLabels: { ente: { name: "Personal", note: "shared" }, kv: 4 },
            theme: "dark",
            updatedAt: 1_765_000_000_000,
        }),
    ).toEqual({
        locale: "en-US",
        sourceLabels: { ente: { name: "Personal", note: "shared" } },
        updatedAt: 1_765_000_000_000,
    });
    expect(normalizeSettings(null)).toEqual({});
    expect(normalizeSettings({ locale: 5 })).toEqual({});
});

/**
 * The card layout is a closed set of two names. The check is that a name
 * travels, that a value this build does not know is dropped instead of
 * surviving, and that a record written before the choice existed reads back as
 * "no choice" — which is what makes `grid` the default.
 */
test("the card layout survives as one of two names", () => {
    for (const layout of ["grid", "large"])
        expect(normalizeSettings({ cardLayout: layout })).toEqual({
            cardLayout: layout,
        });
    // An older record has no such field at all: it must not be invented.
    expect(normalizeSettings({ locale: "zh-CN" })).toEqual({ locale: "zh-CN" });
});

test("a card layout this build does not know is dropped, not kept", () => {
    const rejected = ["compact", "Grid", "", "masonry", 3, null, {}, ["list"]];
    for (const value of rejected)
        expect(normalizeSettings({ cardLayout: value })).toEqual({});
    // The rest of the record still reads, so one bad field loses only itself.
    expect(
        normalizeSettings({ cardLayout: "masonry", locale: "en-US" }),
    ).toEqual({ locale: "en-US" });
});

/**
 * The layout that was removed: a record saved while the list still offered it
 * says `list`. It has to read as `grid` — not as nothing — so the choice is not
 * lost and the other fields in the same box are untouched. No migration runs:
 * the next save writes `grid` back, which the assertions below the read cover.
 */
test("the removed compact layout reads back as the grid", () => {
    expect(normalizeSettings({ cardLayout: "list" })).toEqual({
        cardLayout: "grid",
    });
    expect(
        normalizeSettings({
            cardLayout: "list",
            locale: "zh-CN",
            sourceLabels: { ente: { name: "Personal" } },
        }),
    ).toEqual({
        cardLayout: "grid",
        locale: "zh-CN",
        sourceLabels: { ente: { name: "Personal" } },
    });
});

/** One fake account: settings route plus a vault that unlocks against it. */
async function fakeAccount() {
    const envelope = await createVaultEnvelope(key);
    const handover = { ...handed, vaultId: envelope.vaultId };
    let stored: { box: CipherBox | null; revision: number } = {
        box: null,
        revision: 0,
    };
    const written: { box: CipherBox; baseRevision: number }[] = [];
    let conflictOnce = false;
    const respond = (data: unknown) =>
        Promise.resolve(Response.json({ success: true, data }));
    vi.stubGlobal(
        "fetch",
        vi.fn<typeof globalThis.fetch>((url, init) => {
            if (url === "api/v1/vault/key") return respond({ ...handover });
            if (url === "api/v1/vault" && init?.method === "GET")
                return respond({
                    envelope,
                    index: { vaultRevision: 0, entries: [] },
                    vaultRevision: 0,
                });
            if (url === "api/v1/vault/settings") {
                if (init?.method !== "PUT") return respond(stored);
                if (typeof init.body !== "string")
                    throw new Error("Expected JSON body");
                const { baseRevision, ...box } = JSON.parse(
                    init.body,
                ) as CipherBox & { baseRevision: number };
                // The value itself never goes on the wire, only a box.
                expect(JSON.stringify(box)).not.toContain("zh-TW");
                if (conflictOnce || baseRevision !== stored.revision) {
                    conflictOnce = false;
                    return Promise.resolve(
                        Response.json(
                            {
                                success: false,
                                error: {
                                    code: "SETTINGS_CONFLICT",
                                    message: "Settings have changed elsewhere",
                                },
                            },
                            { status: 409 },
                        ),
                    );
                }
                written.push({ box, baseRevision });
                stored = { box, revision: baseRevision + 1 };
                return respond({ revision: stored.revision });
            }
            throw new Error(`Unexpected request ${url}`);
        }),
    );
    return {
        async open() {
            await unlock();
        },
        stored: () => stored,
        written,
        conflictOnce: () => {
            conflictOnce = true;
        },
    };
}

test("unlocking loads the account's settings instead of the browser's", async () => {
    const account = await fakeAccount();
    await account.open();
    expect(getSettings()).toEqual({});
    await saveSettings({ locale: "zh-TW" });
    const saved = account.stored();
    expect(saved.revision).toBe(1);
    expect(JSON.stringify(saved.box)).not.toContain("zh-TW");
    lock();
    // Locking drops the decrypted copy, and the password with it.
    expect(getSettings()).toEqual({});

    // Another browser with no local state: same account, same preferences.
    await account.open();
    expect(getSettings().locale).toBe("zh-TW");
    expect(account.written).toHaveLength(1);
});

test("a stale write is retried on the current revision instead of failing", async () => {
    const account = await fakeAccount();
    await account.open();
    await saveSettings({ locale: "zh-CN" });
    account.conflictOnce();
    await saveSettings({ sourceLabels: { ente: { name: "Work" } } });
    // The retry read the freshest copy and merged into it, so the earlier
    // language survives; only two writes reached the server.
    expect(account.written).toHaveLength(2);
    expect(getSettings()).toMatchObject({
        locale: "zh-CN",
        sourceLabels: { ente: { name: "Work" } },
    });
    expect(account.stored().revision).toBe(2);
});

test("WebDAV credentials and results reload from the encrypted account settings", async () => {
    const account = await fakeAccount();
    await account.open();
    const target = {
        url: "https://dav.example.test/backups",
        username: "synthetic-webdav-user",
        password: "synthetic-webdav-secret",
    };
    await saveSettings({ webDav: target });
    account.conflictOnce();
    const upload = { at: 1_800_000_000_000, ok: true };
    await saveSettings(({ webDav }) =>
        webDav ? { webDav: { ...webDav, upload } } : undefined,
    );
    const wire = JSON.stringify(account.written);
    for (const value of Object.values(target))
        expect(wire).not.toContain(value);

    lock();
    expect(getSettings().webDav).toBeUndefined();
    await account.open();
    expect(getSettings().webDav).toMatchObject({ ...target, upload });

    await saveSettings(() => undefined);
    expect(account.written).toHaveLength(2);
});
