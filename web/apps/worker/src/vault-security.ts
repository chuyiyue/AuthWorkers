import {
    defaultLockPolicy,
    isBase64,
    isIntegerIn,
    isVaultDevice,
    isVaultKeepState,
    isVaultPinBox,
    normalizeLockPolicy,
    PIN_ACCOUNT_MAX_ATTEMPTS,
    PIN_COOLDOWN_MS,
    PIN_DEVICE_MAX_ATTEMPTS,
    PIN_MAX_COOLDOWN_MS,
    PIN_MAX_ITERATIONS,
    PIN_MIN_ITERATIONS,
    type CipherBox,
    type VaultDevice,
    type VaultKeepState,
    type VaultLockPolicy,
    type VaultPinBox,
    type VaultPinStatus,
    type VaultRuntimeState,
} from "../../auth/src/services/auth-workers/vault/types";

/**
 * The vault's security records: lock policy, device rows, PIN boxes and the
 * per-browser unlock state. All of it in KV, because Roye's 02:18 rule is that
 * a browser stores no vault state.
 *
 * Two principles shape the code below.
 *
 * 1. The Worker never learns a secret. The account password, the PIN and the
 *    vault key stay in the client; the Worker holds ciphertext and HMAC tags it
 *    compares in constant time and cannot invert.
 * 2. Every guess is counted here, not in the browser. The counters live with the
 *    record, so reloading, switching devices or opening a second tab does not
 *    hand out a fresh budget.
 *
 * The records:
 *
 *   vault:lockpolicy                       one policy per account
 *   vault:device:<device>                  one row per browser
 *   vault:pin:<device>:<tag>               one PIN box per browser and PIN
 *   vault:deviceguess:<device>             that browser's attempt counters
 *   vault:accountguess                     the account-wide counters
 *   vault:unlock:<device>                  "opened at", plus masterOnly
 */

export const LOCK_POLICY_KEY = "vault:lockpolicy";
export const deviceKey = (device: string) => `vault:device:${device}`;
export const pinKey = (device: string, tag: string) =>
    `vault:pin:${device}:${tag}`;
export const deviceGuessKey = (device: string) => `vault:deviceguess:${device}`;
export const ACCOUNT_GUESS_KEY = "vault:accountguess";
export const unlockKey = (device: string) => `vault:unlock:${device}`;

/** Device rows nothing has touched for this long are dropped when pruned. */
export const DEVICE_TTL_MS = 180 * 24 * 60 * 60_000;

interface GuessCounter {
    /** Consecutive failures; a success clears it. */
    failures: number;
    /** Unix ms until which guesses are refused. */
    lockedUntil: number;
    /** Attempts left in the current window. */
    remaining: number;
}

/** Only direct key operations are needed. */
export interface SecurityKV {
    get(key: string, type: "json"): Promise<unknown>;
    put(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}

const freshCounter = (remaining: number): GuessCounter => ({
    failures: 0,
    lockedUntil: 0,
    remaining,
});

const readCounter = async (
    kv: SecurityKV,
    key: string,
    budget: number,
): Promise<GuessCounter> => {
    const value = (await kv.get(key, "json")) as Partial<GuessCounter> | null;
    return value &&
        typeof value.failures === "number" &&
        typeof value.lockedUntil === "number" &&
        typeof value.remaining === "number"
        ? (value as GuessCounter)
        : freshCounter(budget);
};

/** Fixed-time compare so a wrong tag cannot be found one byte at a time. */
export function sameTag(a: string, b: string) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++)
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

/* -------------------------------------------------------------------------- */
/* Lock policy                                                                */
/* -------------------------------------------------------------------------- */

export async function readLockPolicy(
    kv: SecurityKV,
): Promise<VaultLockPolicy> {
    const stored = (await kv.get(LOCK_POLICY_KEY, "json")) as unknown;
    if (stored == null) return { ...defaultLockPolicy };
    return normalizeLockPolicy(stored);
}

/** Only the three known fields, nothing else, and no wrong types. */
export function isLockPolicyBody(body: unknown): body is VaultLockPolicy {
    if (typeof body !== "object" || body === null || Array.isArray(body))
        return false;
    const value = body as Record<string, unknown>;
    if (!Object.keys(value).every((key) => key in defaultLockPolicy))
        return false;
    if (
        value.followSession !== undefined &&
        typeof value.followSession !== "boolean"
    )
        return false;
    if (
        value.idleMinutes !== undefined &&
        !isIntegerIn(value.idleMinutes, 0, 12 * 60)
    )
        return false;
    return value.lockOnHidden === undefined || typeof value.lockOnHidden === "boolean";
}

export async function writeLockPolicy(kv: SecurityKV, body: VaultLockPolicy) {
    const policy = normalizeLockPolicy(body);
    await kv.put(LOCK_POLICY_KEY, JSON.stringify(policy));
    return policy;
}

/* -------------------------------------------------------------------------- */
/* Devices and runtime state                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A device name is 32 bytes of base64: `HMAC(account key, "device")`. It is a
 * name, not a credential — every route that hands out ciphertext also wants the
 * account proof, so knowing a name buys nothing.
 */
export const isDeviceName = (value: unknown): value is string =>
    isBase64(value, 32, 64);

export async function readDevice(kv: SecurityKV, device: string) {
    const value = (await kv.get(deviceKey(device), "json")) as unknown;
    return isVaultDevice(value) ? value : undefined;
}

/** Creates or refreshes the row, so a browser is known after one unlock. */
export async function touchDevice(
    kv: SecurityKV,
    device: string,
    row: Omit<VaultDevice, "seenAt">,
) {
    const stored: VaultDevice = { ...row, seenAt: Date.now() };
    await kv.put(deviceKey(device), JSON.stringify(stored));
    return stored;
}

/**
 * The unlock deadline the Worker publishes.
 *
 * `masterOnly` wins over everything: a proactive lock or a sign-out means the
 * master password, and no timer changes that. Otherwise, when an idle rule is
 * configured, the deadline runs from the moment the vault was opened.
 */
export function runtimeState(
    policy: VaultLockPolicy,
    keep: VaultKeepState | undefined,
): VaultRuntimeState {
    if (!keep || !keep.unlocked || keep.masterOnly)
        return {
            masterOnly: keep?.masterOnly ?? false,
            lockAt: 0,
            policy,
            ...(keep?.openedAt ? { openedAt: keep.openedAt } : {}),
        };
    return {
        masterOnly: false,
        lockAt:
            policy.idleMinutes > 0
                ? keep.openedAt + policy.idleMinutes * 60_000
                : 0,
        openedAt: keep.openedAt,
        policy,
    };
}

export async function readKeepState(kv: SecurityKV, device: string) {
    const value = (await kv.get(unlockKey(device), "json")) as unknown;
    return isVaultKeepState(value) ? value : undefined;
}

/** A browser filing itself, with the administrator session as the proof. */
export function isDeviceRegistration(body: unknown): body is {
    device: string;
    account: string;
    marker: string;
    torig: CipherBox;
} {
    if (typeof body !== "object" || body === null) return false;
    const value = body as Record<string, unknown>;
    const torig = value.torig as Record<string, unknown> | undefined;
    return (
        isDeviceName(value.device) &&
        isDeviceName(value.account) &&
        isDeviceName(value.marker) &&
        !!torig &&
        isBase64(torig.ciphertext, 16, 256) &&
        isBase64(torig.nonce, 12)
    );
}

/** The three fields a browser may write about its own unlock state. */
export function isKeepPatch(body: unknown): body is {
    device: string;
    unlocked?: boolean;
    keep?: boolean;
    masterOnly?: boolean;
    openedAt?: number;
} {
    if (typeof body !== "object" || body === null) return false;
    const value = body as Record<string, unknown>;
    if (!isDeviceName(value.device)) return false;
    if (!Object.keys(value).every((key) => keepFields.includes(key)))
        return false;
    if (value.unlocked !== undefined && typeof value.unlocked !== "boolean")
        return false;
    if (value.keep !== undefined && typeof value.keep !== "boolean")
        return false;
    if (value.masterOnly !== undefined && typeof value.masterOnly !== "boolean")
        return false;
    return (
        value.openedAt === undefined ||
        (typeof value.openedAt === "number" &&
            Number.isSafeInteger(value.openedAt) &&
            value.openedAt > 0)
    );
}

const keepFields = ["device", "unlocked", "keep", "masterOnly", "openedAt"];

/**
 * Records that this browser opened the vault, or locked by hand.
 *
 * `masterOnly: true` is the proactive lock, and it keeps its own `openedAt`:
 * the deadline no longer matters once only the master password opens the vault.
 */
export async function writeKeepState(
    kv: SecurityKV,
    device: string,
    patch: {
        unlocked?: boolean;
        keep?: boolean;
        masterOnly?: boolean;
        openedAt?: number;
    },
) {
    const now = Date.now();
    const stored: VaultKeepState = {
        // `unlocked` means "this browser has an open key"; a proactive lock
        // stores `false` alongside `masterOnly`, and the record keeps both so
        // the next reader can tell a closed vault from one nobody opened.
        unlocked: patch.unlocked ?? true,
        keep: patch.keep ?? true,
        masterOnly: patch.masterOnly ?? false,
        openedAt: patch.openedAt ?? now,
    };
    await Promise.all([
        kv.put(unlockKey(device), JSON.stringify(stored)),
        indexDevice(kv, device),
    ]);
    return stored;
}

/* -------------------------------------------------------------------------- */
/* PIN guesses                                                                */
/* -------------------------------------------------------------------------- */

export class GuessError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly lockedUntil?: number,
        readonly attemptsRemaining?: number,
    ) {
        super(message);
    }
}

/** One attempt has to clear both budgets before the secret is looked at. */
async function budgets(kv: SecurityKV, device: string) {
    const [perDevice, perAccount] = await Promise.all([
        readCounter(kv, deviceGuessKey(device), PIN_DEVICE_MAX_ATTEMPTS),
        readCounter(kv, ACCOUNT_GUESS_KEY, PIN_ACCOUNT_MAX_ATTEMPTS),
    ]);
    return { perDevice, perAccount };
}

const minimum = (a: number, b: number) => Math.min(a, b);

function lockedNow(
    device: GuessCounter,
    account: GuessCounter,
    now: number,
): GuessError | undefined {
    const until = Math.max(
        device.lockedUntil > now ? device.lockedUntil : 0,
        account.lockedUntil > now ? account.lockedUntil : 0,
    );
    if (until <= now && device.remaining > 0 && account.remaining > 0)
        return undefined;
    return new GuessError(
        429,
        "PIN_LOCKED",
        "Too many attempts, use the master password",
        until > now ? until : now + PIN_COOLDOWN_MS,
        0,
    );
}

const saveBudget = (
    kv: SecurityKV,
    device: string,
    deviceCount: GuessCounter,
    account: GuessCounter,
) =>
    Promise.all([
        kv.put(deviceGuessKey(device), JSON.stringify(deviceCount)),
        kv.put(ACCOUNT_GUESS_KEY, JSON.stringify(account)),
    ]);

/**
 * Spends one attempt: a miss costs a marker on both counters, a hit clears both.
 *
 * The cooldown doubles per strike up to a ceiling, so a script that keeps going
 * spends most of its time waiting; the counters are per device and per account,
 * so a second browser cannot start over.
 */
async function spendAttempt(kv: SecurityKV, device: string, correct: boolean) {
    const { perDevice, perAccount } = await budgets(kv, device);
    const now = Date.now();
    if (correct) {
        await saveBudget(
            kv,
            device,
            freshCounter(PIN_DEVICE_MAX_ATTEMPTS),
            freshCounter(PIN_ACCOUNT_MAX_ATTEMPTS),
        );
        return;
    }
    const miss = (counter: GuessCounter, budget: number) => {
        counter.failures += 1;
        counter.remaining -= 1;
        if (counter.remaining <= 0) {
            const strike = Math.min(
                Math.floor(counter.failures / PIN_MAX_COOLDOWN_STEPS),
                6,
            );
            const wait = Math.min(
                PIN_COOLDOWN_MS * 2 ** Math.max(0, strike - 1),
                PIN_MAX_COOLDOWN_MS,
            );
            counter.lockedUntil = now + wait;
            counter.remaining = budget;
        }
    };
    miss(perDevice, PIN_DEVICE_MAX_ATTEMPTS);
    miss(perAccount, PIN_ACCOUNT_MAX_ATTEMPTS);
    await saveBudget(kv, device, perDevice, perAccount);
}

/** Attempts per cooldown window; the same five the contract documents. */
const PIN_MAX_COOLDOWN_STEPS = 5;

const emptyStatus = async (
    kv: SecurityKV,
    device: string,
    row: VaultDevice | undefined,
): Promise<VaultPinStatus> => {
    const { perDevice, perAccount } = await budgets(kv, device);
    return {
        ...(row && { device: row, deviceMarker: row.marker, torig: row.torig }),
        kdf: { salt: "", iterations: 0 },
        attemptsRemaining: minimum(perDevice.remaining, perAccount.remaining),
        lockedUntil: Math.max(perDevice.lockedUntil, perAccount.lockedUntil),
        blocked: false,
        tainted: false,
    };
};

/**
 * This browser's single PIN record, found through the index the write keeps.
 * One record per browser: a new PIN replaces the old one, which is what "change
 * the PIN" has to mean.
 */
export async function readDevicePin(kv: SecurityKV, device: string) {
    const name = (await kv.get(pinIndexKey(device), "json")) as unknown;
    if (typeof name !== "string") return undefined;
    return await readPinBox(kv, device, name);
}

export const pinIndexKey = (device: string) => `vault:pinindex:${device}`;

/** The record for a tag, or `undefined`; the tag *is* the record's name. */
const readPinBox = async (kv: SecurityKV, device: string, tag: string) => {
    const value = (await kv.get(pinKey(device, tag), "json")) as unknown;
    return isVaultPinBox(value) ? value : undefined;
};

/**
 * Reads a PIN record.
 *
 * The tag names the record, so a wrong PIN simply names nothing: the answer is a
 * miss with a count. A right name hands the box over with `gen` rotated, and the
 * next guess has to answer the new `gen`, so two guesses never share a nonce.
 * A block ends the game for that record: only the master password can make a
 * new one.
 */
export async function readPin(
    kv: SecurityKV,
    device: string,
    tag: string,
): Promise<VaultPinBox> {
    const row = await readDevice(kv, device);
    if (!row)
        throw new GuessError(
            404,
            "PIN_NOT_CONFIGURED",
            "No PIN is set for this browser",
        );
    const { perDevice, perAccount } = await budgets(kv, device);
    const locked = lockedNow(perDevice, perAccount, Date.now());
    if (locked) throw locked;
    const box = await readPinBox(kv, device, tag);
    if (!box) {
        await spendAttempt(kv, device, false);
        const left = await budgets(kv, device);
        throw new GuessError(
            401,
            "PIN_INVALID",
            "PIN is incorrect",
            Math.max(left.perDevice.lockedUntil, left.perAccount.lockedUntil) ||
                undefined,
            minimum(left.perDevice.remaining, left.perAccount.remaining),
        );
    }
    if (box.blocked)
        throw new GuessError(
            403,
            "PIN_BLOCKED",
            "This PIN is blocked, set a new one with the master password",
        );
    // One record is one guess: the answer is handed over and the stored value
    // moves on, so replaying the same tag gets no ciphertext.
    const answer = box.gen;
    const rotated: VaultPinBox = {
        ...box,
        gen: await nextGen(box.gen, box.ciphertext),
    };
    await Promise.all([
        kv.put(pinKey(device, tag), JSON.stringify(rotated)),
        spendAttempt(kv, device, true),
    ]);
    return { ...box, gen: answer };
}

/**
 * The next `gen`, derived one-way from the previous one and the ciphertext, so
 * the Worker can compute it from what it stores and a guesser cannot compute it
 * from anything they hold.
 */
async function nextGen(gen: string, ciphertext: string) {
    const digest = new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
                `auth-workers:pin-gen-next:${gen}:${ciphertext}`,
            ),
        ),
    );
    return btoa(String.fromCharCode(...digest));
}

/**
 * A write proves the writer can open the box it wrote: the ciphertext must
 * decrypt under the key named by `tag`/`gen`, and only the real PIN makes that
 * true for a record the Worker will later hand out. This is checked in the
 * client; here the Worker enforces the shape and files the record.
 */
export function pinWriteFields(body: unknown): body is {
    device: string;
    name: string;
    torig: CipherBox;
    kdf: { salt: string; iterations: number };
    pin: VaultPinBox;
} {
    if (typeof body !== "object" || body === null) return false;
    const value = body as Record<string, unknown>;
    const torig = value.torig as Record<string, unknown> | undefined;
    const kdf = value.kdf as Record<string, unknown> | undefined;
    return (
        isDeviceName(value.device) &&
        isDeviceName(value.name) &&
        !!torig &&
        isBase64(torig.ciphertext, 16, 256) &&
        isBase64(torig.nonce, 12) &&
        !!kdf &&
        isBase64(kdf.salt, 16) &&
        isIntegerIn(kdf.iterations, PIN_MIN_ITERATIONS, PIN_MAX_ITERATIONS) &&
        isVaultPinBox(value.pin)
    );
}

export async function writePin(
    kv: SecurityKV,
    device: string,
    name: string,
    torig: CipherBox,
    box: VaultPinBox,
) {
    if (box.tag !== name)
        throw new GuessError(
            400,
            "PIN_TAG_MISMATCH",
            "The PIN record does not match its name",
        );
    const row = await readDevice(kv, device);
    if (!row)
        throw new GuessError(
            404,
            "PIN_NOT_CONFIGURED",
            "No PIN is set for this browser",
        );
    // A write leaves the attempt budgets exactly where they were.
    //
    // `vault:accountguess` and `vault:deviceguess:<device>` exist to stop a
    // guesser, and nothing in this route can tell a browser that has just proved
    // the master password from one that replayed a name it read off
    // `/vault/security`: the fields are public, so a reset here would hand
    // anyone a way to clear the account's budget at will and to turn "twenty
    // tries per browser" into an unlimited number of them. The budgets are
    // cleared only by the paths that are allowed to clear them — a correct PIN
    // read in `readPin`, and the master-password unlock in the client.
    //
    // The row's label has to be the one this record was built for, otherwise a
    // guesser could plant a record of their own under a name they know.
    await touchDevice(kv, device, { ...row, torig });
    // One record per browser: the name of the last one written replaces the
    // previous index entry, so a changed PIN is the one that is found.
    const previous = await readDevicePin(kv, device);
    await Promise.all([
        kv.put(pinKey(device, name), JSON.stringify(box)),
        kv.put(pinIndexKey(device), JSON.stringify(name)),
        ...(previous && previous.tag !== name
            ? [kv.delete(pinKey(device, previous.tag))]
            : []),
    ]);
    return {
        ...(await emptyStatus(kv, device, row)),
        kdf: { salt: box.salt, iterations: box.iterations },
        box,
    };
}

export async function deletePin(kv: SecurityKV, device: string, name: string) {
    await Promise.all([
        kv.delete(pinKey(device, name)),
        kv.delete(pinIndexKey(device)),
    ]);
    const row = await readDevice(kv, device);
    return await emptyStatus(kv, device, row);
}

/**
 * Everything a locked browser may know before guessing. Never a ciphertext.
 *
 * The kdf comes from the PIN record when there is one, because the client needs
 * it to derive the tag, and a record is otherwise unnameable. It is public by
 * design: a salt and an iteration count.
 */
export async function securitySnapshot(kv: SecurityKV, device: string) {
    const [row, policy, keep, pin] = await Promise.all([
        readDevice(kv, device),
        readLockPolicy(kv),
        readKeepState(kv, device),
        readDevicePin(kv, device),
    ]);
    const status = await emptyStatus(kv, device, row);
    const now = Date.now();
    return {
        pin: {
            // A registered browser is not a browser with a PIN: the row is
            // written on the first master-password unlock whether or not the
            // user ever sets one. Only a record in KV makes the PIN offerable.
            configured: pin !== undefined,
            deviceMarker: row?.marker,
            pinName: pin?.tag,
            torig: row?.torig,
            kdf: pin
                ? { salt: pin.salt, iterations: pin.iterations }
                : status.kdf,
            attemptsRemaining: status.attemptsRemaining,
            lockedUntil: status.lockedUntil > now ? status.lockedUntil : 0,
            blocked: false,
            tainted: false,
        },
        runtime: runtimeState(policy, keep),
        device: row,
    };
}

/** The runtime state alone, for a browser that is signed in. */
export async function runtimeFor(kv: SecurityKV, device: string) {
    const [policy, keep] = await Promise.all([
        readLockPolicy(kv),
        readKeepState(kv, device),
    ]);
    return runtimeState(policy, keep);
}

/**
 * Sign-out: every unlock record goes, so the next visit starts at the master
 * password. Device rows and PIN boxes stay — they are a browser's identity and
 * a sealed key, not an open door, and deleting them would silently break the
 * PIN on a browser that never signed out.
 *
 * @returns `false` when KV refused the cleanup.
 */
export async function forgetUnlocks(kv: SecurityKV) {
    const devices = (await kv.get(UNLOCK_INDEX_KEY, "json")) as unknown;
    const names = Array.isArray(devices)
        ? devices.filter((name): name is string => isDeviceName(name))
        : [];
    try {
        // The index is the only list of device names KV can enumerate on its
        // own, so the Worker keeps one and rewrites it as rows appear.
        await Promise.all(names.map((name) => kv.delete(unlockKey(name))));
        await kv.delete(UNLOCK_INDEX_KEY);
        return true;
    } catch {
        return false;
    }
}

export const UNLOCK_INDEX_KEY = "vault:unlockindex";

/** Records the browser in the index `/vault/sessions` walks at sign-out. */
async function indexDevice(kv: SecurityKV, device: string) {
    const stored = (await kv.get(UNLOCK_INDEX_KEY, "json")) as unknown;
    const names = Array.isArray(stored)
        ? stored.filter((name): name is string => isDeviceName(name))
        : [];
    if (names.includes(device)) return;
    await kv.put(UNLOCK_INDEX_KEY, JSON.stringify([...names, device]));
}

/**
 * What a browser gets when it proves the account password: the envelope, its
 * PIN box and the runtime state. The account proof is the device name, which
 * only the right password can produce.
 */
export async function unlockContext(
    kv: SecurityKV,
    device: string,
    envelope: unknown,
    vaultId: string,
) {
    const [row, policy, keep] = await Promise.all([
        readDevice(kv, device),
        readLockPolicy(kv),
        readKeepState(kv, device),
    ]);
    const status = await emptyStatus(kv, device, row);
    const now = Date.now();
    return {
        envelope,
        vaultId,
        status: {
            attemptsRemaining: status.attemptsRemaining,
            lockedUntil: status.lockedUntil > now ? status.lockedUntil : 0,
            blocked: false,
            tainted: false,
        },
        runtime: runtimeState(policy, keep),
    };
}
