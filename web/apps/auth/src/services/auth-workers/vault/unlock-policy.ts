/**
 * When the vault locks itself.
 *
 * Roye's 02:16 rule, plus the 02:18 correction that moved the setting out of the
 * browser: the whole policy is one KV record per account, so choosing "15
 * minutes" on a laptop means 15 minutes on the phone too. Nothing here reads or
 * writes storage of its own; the Worker owns the record and this module only
 * normalises it, applies it and describes it.
 *
 * - The default follows the administrator session. A refresh or a route change
 *   keeps the vault open; signing out or losing the session locks it.
 * - Optionally, an idle timeout. It counts from the last interaction, not from
 *   the unlock, so a tab someone is reading in does not lock under them.
 * - Optionally, locking the moment the tab goes to the background.
 *
 * Both optional rules stack on top of the session rule, and the deadline is
 * computed by the Worker so a stale tab and the server agree on when the vault
 * closed.
 */

import {
    defaultLockPolicy,
    MAX_IDLE_MINUTES,
    normalizeLockPolicy,
    type VaultLockPolicy,
    type VaultRuntimeState,
} from "./types";

export { defaultLockPolicy, normalizeLockPolicy };
export type { VaultLockPolicy, VaultRuntimeState };

export const idleChoices = [5, 15, 30, 60] as const;

export const maxIdleMinutes = MAX_IDLE_MINUTES;

/** The rule the settings screen offers as a one-tap preset. */
export const isIdleChoice = (minutes: number): boolean =>
    (idleChoices as readonly number[]).includes(minutes);

export const idleMilliseconds = (policy: VaultLockPolicy) =>
    policy.idleMinutes > 0 ? policy.idleMinutes * 60_000 : 0;

/**
 * The deadline for an unlock at `openedAt`, or `undefined` when the policy has
 * no timed rule. The session rule is not a deadline: it is the absence of a
 * reason to lock, which is why `isLockedOut` also takes the session state.
 */
export function policyDeadline(
    policy: VaultLockPolicy,
    openedAt: number,
): number | undefined {
    const window = idleMilliseconds(policy);
    return window > 0 ? openedAt + window : undefined;
}

/**
 * Whether a vault opened at `openedAt` and last touched at `lastActivityAt`
 * must be locked now. `lockAt` from the Worker wins when it is present, so a
 * tab that slept through its deadline does not get to extend it.
 */
export function isLockedOut(
    policy: VaultLockPolicy,
    {
        openedAt,
        lastActivityAt,
        now,
        lockAt,
        hidden,
    }: {
        openedAt: number;
        lastActivityAt: number;
        now: number;
        lockAt?: number;
        hidden?: boolean;
    },
): boolean {
    if (policy.lockOnHidden && hidden) return true;
    if (lockAt !== undefined && lockAt > 0) return now >= lockAt;
    const deadline = policyDeadline(policy, Math.max(openedAt, lastActivityAt));
    return deadline !== undefined && now >= deadline;
}

/**
 * The effective rule in one line, for the settings summary. Kept here so the
 * wording and the behaviour cannot drift apart.
 *
 * @returns translation keys and their values, not prose: the caller renders.
 */
export interface LockPolicyLine {
    key: string;
    values?: Record<string, number>;
}

export function describeLockPolicy(policy: VaultLockPolicy): LockPolicyLine[] {
    const parts: LockPolicyLine[] = [{ key: "aw_vault_lock_rule_session" }];
    if (policy.idleMinutes > 0)
        parts.push({
            key: "aw_vault_lock_rule_idle",
            values: { minutes: policy.idleMinutes },
        });
    if (policy.lockOnHidden) parts.push({ key: "aw_vault_lock_rule_hidden" });
    return parts;
}

/** The runtime state a first-run deployment behaves like: nothing stored yet. */
export const defaultRuntimeState: VaultRuntimeState = {
    masterOnly: false,
    lockAt: 0,
    policy: { ...defaultLockPolicy },
};
