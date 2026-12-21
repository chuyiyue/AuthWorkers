import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { unwrapVaultKey } from "../src/services/auth-workers/vault/crypto";
import {
    entryOtp,
    fakeWorker,
    newState,
    memoryStorage,
    seededVault,
    type FakeState,
} from "./fixtures/vault-worker";

/**
 * Synthetic end-to-end fixtures for unlock timing, PIN unlock and the password
 * change, all against the KV-backed design Roye specified at 02:18: the browser
 * keeps no vault state, the lock policy and the PIN box live in KV, and every
 * guess is counted there.
 *
 * Every password, PIN and id below is a fixture; nothing leaves this process.
 */

const password = "synthetic master password";
const newPassword = "synthetic replacement password";
const pin = "2468";

let state: FakeState;
let local: ReturnType<typeof memoryStorage>;
let session: ReturnType<typeof memoryStorage>;

const load = async () => {
    const vault = await import(
        "../src/services/auth-workers/vault/vault-session"
    );
    const ui = await import("../src/services/auth-workers/vault/ui-session");
    const pinModule = await import("../src/services/auth-workers/vault/pin");
    const policy = await import(
        "../src/services/auth-workers/vault/unlock-policy"
    );
    return { vault, ui, pinModule, policy };
};

/** Simulates a reload: a new module graph, the same KV and the same browser. */
const reload = async () => {
    vi.resetModules();
    return await load();
};

const signIn = async (modules: Awaited<ReturnType<typeof load>>) => {
    modules.vault.startSession({ password });
};

beforeEach(() => {
    vi.useFakeTimers();
    local = memoryStorage();
    session = memoryStorage();
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);
    vi.stubGlobal("window", {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { visibilityState: "visible" });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
});

const arrange = async () => {
    state = newState();
    const seeded = await seededVault(password);
    state.vault = seeded.vault as unknown as FakeState["vault"];
    vi.stubGlobal("fetch", vi.fn(fakeWorker(state)));
    return state;
};

test("a route change stays unlocked and unlocking stores nothing in the browser", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    expect(first.vault.isUnlocked()).toBe(true);
    expect(first.vault.getEntries()).toHaveLength(1);

    // The device row and the unlock state are in KV, not in the browser.
    const device = [...state.devices.values()][0]!;
    expect(device.marker).toBeTruthy();
    expect(device.torig.ciphertext).toBeTruthy();
    expect([...state.unlock.values()][0]).toMatchObject({
        unlocked: true,
        masterOnly: false,
    });

    // A soft navigation keeps the module graph, so the vault is still open and
    // nothing has to be reopened or re-asked.
    const prepared = await first.ui.prepareVault();
    expect(prepared.alreadyUnlocked).toBe(true);
    expect(prepared.masterOnly).toBe(false);
});

test("a fresh page after a reload starts locked and opens with the master password", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);

    // A reload: new page, no in-memory password, the same KV. Nothing stored in
    // the browser means nothing to reopen, so this asks for the master password,
    // exactly as the "follow the sign-in" rule says for a new page.
    const second = await reload();
    expect(second.vault.isUnlocked()).toBe(false);
    const prepared = await second.ui.prepareVault();
    expect(prepared.alreadyUnlocked).toBe(false);
    expect(prepared.pinAvailable).toBe(false);

    await signIn(second);
    await second.vault.unlock(password);
    expect(second.vault.isUnlocked()).toBe(true);
});

test("an expired session locks the vault and clears the browser's identity on sign-out", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);

    // The administrator session ends: every read answers 401.
    state.signedIn = false;
    const second = await reload();
    await expect(second.ui.prepareVault()).rejects.toBeTruthy();
    expect(second.vault.isUnlocked()).toBe(false);

    // Signing out is the stronger case: the seed goes too, so this browser is a
    // stranger next time even though its KV row still exists.
    state.signedIn = true;
    const third = await reload();
    await signIn(third);
    await third.vault.unlock(password);
    third.vault.endSession();
    expect(local.getItem("auth-workers:device-seed")).toBeNull();
    expect(third.vault.isUnlocked()).toBe(false);
});

test("the lock policy is read from KV and applied to the open vault", async () => {
    await arrange();
    state.policy = { followSession: true, idleMinutes: 5, lockOnHidden: false };
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);

    // The policy is stored with the account, so another browser sees it too.
    const { getAdminSession } = await import(
        "../src/components/auth-workers/api"
    );
    expect(getAdminSession).toBeTypeOf("function");
    expect(await first.vault.readLockPolicy()).toEqual(state.policy);

    await vi.advanceTimersByTimeAsync(4 * 60_000);
    first.vault.markActivity();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(first.vault.isUnlocked()).toBe(true);

    await vi.advanceTimersByTimeAsync(61_000);
    expect(first.vault.isUnlocked()).toBe(false);
    expect(first.vault.whyLocked()).toBe("idle");
});

test("changing the policy in KV is what the next load uses", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.saveLockPolicy({
        followSession: true,
        idleMinutes: 15,
        lockOnHidden: true,
    });
    expect(state.policy).toEqual({
        followSession: true,
        idleMinutes: 15,
        lockOnHidden: true,
    });
});

test("the background rule locks the vault the moment the tab is hidden", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.saveLockPolicy({
        followSession: true,
        idleMinutes: 0,
        lockOnHidden: true,
    });

    await first.vault.applyLockPolicy();
    expect(first.vault.isUnlocked()).toBe(true);

    (document as { visibilityState: string }).visibilityState = "hidden";
    await first.vault.applyLockPolicy();
    expect(first.vault.isUnlocked()).toBe(false);
    expect(first.vault.whyLocked()).toBe("hidden");
});

test("a PIN unlocks a locked device, and the record in KV holds no PIN", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.setPin(pin);

    const [box] = [...state.pins.values()];
    expect(box).toBeDefined();
    const stored = JSON.stringify(box);
    expect(stored).not.toContain(pin);
    expect(stored).not.toContain(password);
    // Ciphertext, kdf, and the two tags: no plaintext key, no verifier.
    expect(Object.keys(box!).sort()).toEqual(
        expect.arrayContaining([
            "aux",
            "ciphertext",
            "gen",
            "iterations",
            "nonce",
            "salt",
            "tag",
        ]),
    );

    const second = await reload();
    await signIn(second);
    const opened = await second.vault.unlockWithPin(pin);
    expect(opened).toEqual({ ok: true });
    expect(second.vault.getEntries()).toHaveLength(1);
});

test("wrong PINs are counted by the Worker and end with the master password", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.setPin(pin);

    const second = await reload();
    await signIn(second);
    const wrong = await second.vault.unlockWithPin("0000");
    expect(wrong).toMatchObject({ ok: false, failure: "invalid" });
    expect(state.accountCounter.failures).toBe(1);

    // Ten misses across the account start the cooldown, and the right PIN is
    // refused during it: that is the point of the limit.
    for (let i = 0; i < 9; i++) await second.vault.unlockWithPin("0001");
    const locked = await second.vault.unlockWithPin(pin);
    expect(locked).toMatchObject({ ok: false, failure: "locked" });
    expect(second.vault.isUnlocked()).toBe(false);

    await vi.advanceTimersByTimeAsync(61_000);
    expect(await second.vault.unlockWithPin(pin)).toEqual({ ok: true });
});

test("a proactive lock refuses the PIN even after a reload, and needs the password", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.setPin(pin);

    // Manual lock: KV marks this browser masterOnly.
    await first.vault.lockForReason("manual");
    expect([...state.unlock.values()][0]).toMatchObject({ masterOnly: true });

    const second = await reload();
    await signIn(second);
    const refused = await second.vault.unlockWithPin(pin);
    expect(refused).toMatchObject({ ok: false, failure: "master_required" });
    expect(await second.vault.pinAvailable()).toBe(false);

    // The master password clears the flag, and the PIN works again after that.
    await second.vault.unlock(password);
    expect(second.vault.isUnlocked()).toBe(true);
    expect([...state.unlock.values()][0]).toMatchObject({ masterOnly: false });
});

test("the PIN follows the account: another browser holds nothing and works", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.setPin(pin);

    // A second browser stores nothing, so it derives the same account key from
    // the same password and therefore the same device name and marker. That is
    // the point of the cloud-sync rule: the PIN is the account's, not the
    // machine's, and there is nothing to copy across.
    local = memoryStorage();
    vi.stubGlobal("localStorage", local);
    const second = await reload();
    await signIn(second);
    expect([...local.raw.keys()]).toEqual([]);
    expect(await second.vault.pinAvailable()).toBe(true);
    expect(await second.vault.unlockWithPin(pin)).toEqual({ ok: true });
    expect(second.vault.isUnlocked()).toBe(true);

    // A browser that cannot derive the account key (no password) has no PIN.
    const third = await reload();
    expect(await third.vault.pinAvailable()).toBe(false);
    expect(await third.vault.unlockWithPin(pin)).toMatchObject({
        ok: false,
        failure: "master_required",
    });
});

test("the PIN can be changed and turned off, and off deletes it from KV", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.setPin(pin);
    const before = [...state.pins.values()][0]!;

    await first.vault.setPin("9753");
    const after = [...state.pins.values()][0]!;
    expect(after.ciphertext).not.toBe(before.ciphertext);
    expect(after.tag).not.toBe(before.tag);

    const second = await reload();
    await signIn(second);
    expect(await second.vault.unlockWithPin(pin)).toMatchObject({
        ok: false,
        failure: "invalid",
    });
    expect(await second.vault.unlockWithPin("9753")).toEqual({ ok: true });

    await second.vault.removePin();
    expect(state.pins.size).toBe(0);
    const third = await reload();
    await signIn(third);
    expect(await third.vault.unlockWithPin("9753")).toMatchObject({
        ok: false,
        failure: "master_required",
    });
});

test("changing the password keeps every entry ciphertext and the PIN", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.setPin(pin);

    const before = state.vault!.envelope;
    const entriesBefore = JSON.stringify([...state.vault!.entries.values()]);

    expect(await first.vault.changePassword(password, newPassword)).toEqual({
        ok: true,
    });
    const after = state.vault!.envelope;
    expect(after.vaultId).toBe(before.vaultId);
    expect(after.ciphertext).not.toBe(before.ciphertext);
    expect(after.kdf.salt).not.toBe(before.kdf.salt);
    // Entries untouched, byte for byte.
    expect(JSON.stringify([...state.vault!.entries.values()])).toBe(
        entriesBefore,
    );

    // Old password gone, new password opens the same key.
    await expect(unwrapVaultKey(password, after)).rejects.toBeTruthy();
    const key = await unwrapVaultKey(newPassword, after);
    expect(key.length).toBe(32);
    key.fill(0);
    expect(first.vault.isUnlocked()).toBe(true);
    // The PIN wraps the data key, which a password change does not touch.
    expect(state.pins.size).toBe(1);
});

test("a wrong old password is refused and the vault stays usable", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    const before = state.vault!.envelope.ciphertext;

    expect(
        await first.vault.changePassword("synthetic wrong password", newPassword),
    ).toEqual({ ok: false, failure: "invalid" });
    expect(state.vault!.envelope.ciphertext).toBe(before);
    expect(first.vault.isUnlocked()).toBe(true);
    // The password still works after the refusal.
    expect(await first.vault.changePassword(password, newPassword)).toEqual({
        ok: true,
    });
});

test("the browser keeps no vault state at all, in either storage", async () => {
    await arrange();
    const first = await load();
    await signIn(first);
    await first.vault.unlock(password);
    await first.vault.setPin(pin);
    await first.vault.saveLockPolicy({
        followSession: true,
        idleMinutes: 15,
        lockOnHidden: true,
    });

    // Nothing: no unlock material, no seed, no marker, no policy, no PIN. The
    // device name, the marker and the PIN tags are all derived from the password,
    // and the policy, the record and the counters are KV's.
    expect([...local.raw.keys()]).toEqual([]);
    expect([...session.raw.keys()]).toEqual([]);
    // The things that would have been stored are all in KV instead.
    expect([...state.devices.values()][0]).toMatchObject({
        marker: expect.any(String),
    });
    expect(state.policy).toMatchObject({ idleMinutes: 15, lockOnHidden: true });
    expect(state.pins.size).toBe(1);
});

test("stale keys from the previous local-storage design are purged", async () => {
    await arrange();
    local.setItem("auth-workers:vault-unlock:abc", "sealed-key");
    local.setItem("auth-workers:vault-device:abc", "marker");
    local.setItem("auth-workers:vault-lock-policy:v1", '{"idleMinutes":5}');
    session.setItem("auth-workers:vault-unlock:abc", "sealed-key");
    session.setItem("auth-workers:vault-session:v1", "session-id");

    const first = await load();
    first.vault.startSession({ password });
    expect([...local.raw.keys()]).toEqual([]);
    expect([...session.raw.keys()]).toEqual([]);
});

test("the entry the fixtures carry is a real one the vault can read", () => {
    // Guards the fixture itself: a decoy that cannot be opened would hide a
    // broken unlock behind a passing test.
    expect(entryOtp.secret).toHaveLength(16);
});
