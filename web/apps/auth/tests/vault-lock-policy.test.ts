import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
    defaultLockPolicy,
    defaultRuntimeState,
    describeLockPolicy,
    idleChoices,
    idleMilliseconds,
    isIdleChoice,
    isLockedOut,
    maxIdleMinutes,
    normalizeLockPolicy,
    policyDeadline,
} from "../src/services/auth-workers/vault/unlock-policy";

/**
 * Lock-rule fixtures. Every value is synthetic and every assertion is about the
 * pure policy module: the rule itself lives in KV (see the vault PIN tests), so
 * nothing here touches storage, the network or a real deployment.
 *
 * The clock is faked so an idle window can be exercised without waiting.
 */

const start = 1_700_000_000_000;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

test("the default rule follows the sign-in and adds no timer", () => {
    expect(defaultLockPolicy).toEqual({
        followSession: true,
        idleMinutes: 0,
        lockOnHidden: false,
    });
    expect(policyDeadline(defaultLockPolicy, start)).toBeUndefined();
    expect(
        isLockedOut(defaultLockPolicy, {
            openedAt: start,
            lastActivityAt: start,
            now: start + 86_400_000,
        }),
    ).toBe(false);
    expect(describeLockPolicy(defaultLockPolicy)).toEqual([
        { key: "aw_vault_lock_rule_session" },
    ]);
});

test("an idle rule locks exactly at the minute the user chose", () => {
    const policy = normalizeLockPolicy({
        followSession: true,
        idleMinutes: 15,
        lockOnHidden: false,
    });
    expect(policy.idleMinutes).toBe(15);
    expect(policyDeadline(policy, start)).toBe(start + 15 * 60_000);
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start,
            now: start + 15 * 60_000 - 1,
        }),
    ).toBe(false);
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start,
            now: start + 15 * 60_000,
        }),
    ).toBe(true);
    expect(describeLockPolicy(policy)).toEqual([
        { key: "aw_vault_lock_rule_session" },
        { key: "aw_vault_lock_rule_idle", values: { minutes: 15 } },
    ]);
});

test("activity pushes the idle deadline forward", () => {
    const policy = normalizeLockPolicy({ idleMinutes: 5 });
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start + 4 * 60_000,
            now: start + 6 * 60_000,
        }),
    ).toBe(false);
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start + 4 * 60_000,
            now: start + 9 * 60_000,
        }),
    ).toBe(true);
});

test("the Worker's deadline wins over a tab that slept through it", () => {
    const policy = normalizeLockPolicy({ idleMinutes: 30 });
    // A tab whose own activity would still allow it is still locked when KV
    // already published a deadline that has passed.
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start,
            now: start + 31 * 60_000,
            lockAt: start + 30 * 60_000,
        }),
    ).toBe(true);
    // A deadline in the future is honoured too, even when the local rule would
    // have expired: the server is the one that decides.
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start,
            now: start + 60_000,
            lockAt: start + 30 * 60_000,
        }),
    ).toBe(false);
});

test("the background rule locks at once and is part of the summary", () => {
    const policy = normalizeLockPolicy({ idleMinutes: 5, lockOnHidden: true });
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start,
            now: start,
            hidden: true,
        }),
    ).toBe(true);
    expect(
        isLockedOut(policy, {
            openedAt: start,
            lastActivityAt: start,
            now: start,
            hidden: false,
        }),
    ).toBe(false);
    expect(describeLockPolicy(policy).map((line) => line.key)).toEqual([
        "aw_vault_lock_rule_session",
        "aw_vault_lock_rule_idle",
        "aw_vault_lock_rule_hidden",
    ]);
});

test("a damaged or weakening policy falls back to the default", () => {
    for (const raw of [
        undefined,
        null,
        "not a policy",
        ["idleMinutes"],
        { followSession: false, idleMinutes: -5 },
        { idleMinutes: "15" },
        { idleMinutes: 99_999 },
        { idleMinutes: 12.5 },
    ]) {
        const policy = normalizeLockPolicy(raw);
        // Never "unlocked until the tab closes", never a negative window and
        // never a value the Worker would refuse.
        expect(policy.followSession).toBe(true);
        expect(policy.idleMinutes).toBeGreaterThanOrEqual(0);
        expect(policy.idleMinutes).toBeLessThanOrEqual(maxIdleMinutes);
        expect(Number.isSafeInteger(policy.idleMinutes)).toBe(true);
        expect(policy.lockOnHidden).toBe(false);
    }
    // The session rule cannot be switched off, only added to.
    expect(normalizeLockPolicy({ followSession: false, idleMinutes: 30 })).toEqual(
        { followSession: true, idleMinutes: 30, lockOnHidden: false },
    );
    expect(normalizeLockPolicy({ idleMinutes: maxIdleMinutes })).toMatchObject({
        idleMinutes: maxIdleMinutes,
    });
});

test("the presets are what the settings screen offers, and time is in ms", () => {
    expect(idleChoices).toEqual([5, 15, 30, 60]);
    for (const minutes of idleChoices) {
        expect(isIdleChoice(minutes)).toBe(true);
        expect(idleMilliseconds({ followSession: true, idleMinutes: minutes, lockOnHidden: false })).toBe(
            minutes * 60_000,
        );
    }
    expect(isIdleChoice(7)).toBe(false);
    expect(
        idleMilliseconds({ followSession: true, idleMinutes: 0, lockOnHidden: false }),
    ).toBe(0);
    expect(maxIdleMinutes).toBe(12 * 60);
});

test("a first-run deployment starts as the default rule, not master-only", () => {
    expect(defaultRuntimeState).toEqual({
        masterOnly: false,
        lockAt: 0,
        policy: { followSession: true, idleMinutes: 0, lockOnHidden: false },
    });
});
