import type {
    CipherBox,
    VaultEnvelope,
    VaultPinBox,
} from "../../src/services/auth-workers/vault/types";
import {
    createVaultEnvelope,
    encryptEntry,
} from "../../src/services/auth-workers/vault/crypto";

/**
 * A synthetic Worker for the client tests.
 *
 * It mirrors `apps/worker/src/vault-security.ts` closely enough that the client
 * is exercised against the contract rather than against a mock that always says
 * yes: the same tag/gen rotation, the same per-device and per-account counters,
 * the same rotation of `gen` on every read, the same master-only switch. Every
 * value here is a fixture and no request leaves this process.
 */

export interface FakeVault {
    envelope: VaultEnvelope;
    entries: Map<string, unknown>;
    providers: never[];
    /** Last sealed preferences box; the Worker never reads inside it. */
    settings?: { ciphertext: string; nonce: string; revision: number };
}

export interface FakeDevice {
    device: string;
    marker: string;
    torig: CipherBox;
    seenAt: number;
}

export interface Counter {
    failures: number;
    lockedUntil: number;
    remaining: number;
}

export interface FakeState {
    vault?: FakeVault;
    devices: Map<string, FakeDevice>;
    pins: Map<string, VaultPinBox>;
    unlock: Map<string, { unlocked: boolean; keeper: boolean; masterOnly: boolean; openedAt: number }>;
    deviceCounters: Map<string, Counter>;
    accountCounter: Counter;
    policy: { followSession: true; idleMinutes: number; lockOnHidden: boolean };
    signedIn: boolean;
    /** Every request the client made, for the "nothing local" assertions. */
    calls: string[];
}

export const newState = (): FakeState => ({
    devices: new Map(),
    pins: new Map(),
    unlock: new Map(),
    deviceCounters: new Map(),
    accountCounter: { failures: 0, lockedUntil: 0, remaining: 10 },
    policy: { followSession: true, idleMinutes: 0, lockOnHidden: false },
    signedIn: true,
    calls: [],
});

const respond = (data: unknown, status = 200) =>
    Promise.resolve(
        Response.json(
            status >= 400
                ? { success: false, error: data }
                : { success: true, data },
            { status },
        ),
    );

const counter = async (state: FakeState, device: string): Promise<Counter> => {
    const existing = state.deviceCounters.get(device);
    if (existing) return existing;
    const created = { failures: 0, lockedUntil: 0, remaining: 20 };
    state.deviceCounters.set(device, created);
    return created;
};

const nextGen = async (gen: string, ciphertext: string) => {
    const digest = new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
                `auth-workers:pin-gen-next:${gen}:${ciphertext}`,
            ),
        ),
    );
    return btoa(String.fromCharCode(...digest));
};

export const runtimeOf = (state: FakeState, device: string) => {
    const keep = state.unlock.get(device);
    const policy = state.policy;
    if (!keep || !keep.unlocked || keep.masterOnly)
        return {
            masterOnly: keep?.masterOnly ?? false,
            lockAt: 0,
            policy,
            ...(keep?.openedAt ? { openedAt: keep.openedAt } : {}),
        };
    return {
        masterOnly: false,
        lockAt: policy.idleMinutes > 0 ? keep.openedAt + policy.idleMinutes * 60_000 : 0,
        openedAt: keep.openedAt,
        policy,
    };
};

const pinIndex = new Map<string, string>();

const devicePin = (state: FakeState, device: string) => {
    const name = pinIndex.get(device);
    const box = name ? state.pins.get(`${device}:${name}`) : undefined;
    return name && box ? { name, box } : undefined;
};

const statusOf = async (state: FakeState, device: string) => {
    const row = state.devices.get(device);
    const owned = await counter(state, device);
    const pin = devicePin(state, device);
    return {
        deviceMarker: row?.marker,
        pinName: pin?.name,
        torig: row?.torig,
        kdf: pin
            ? { salt: pin.box.salt, iterations: pin.box.iterations }
            : { salt: "", iterations: 0 },
        attemptsRemaining: Math.min(owned.remaining, state.accountCounter.remaining),
        lockedUntil: Math.max(owned.lockedUntil, state.accountCounter.lockedUntil),
        blocked: false,
        tainted: false,
    };
};

export function fakeWorker(state: FakeState) {
    const spend = (device: string, correct: boolean) => {
        const owned = state.deviceCounters.get(device) ?? {
            failures: 0,
            lockedUntil: 0,
            remaining: 20,
        };
        state.deviceCounters.set(device, owned);
        if (correct) {
            owned.failures = 0;
            owned.remaining = 20;
            owned.lockedUntil = 0;
            state.accountCounter = { failures: 0, lockedUntil: 0, remaining: 10 };
            return;
        }
        const miss = (target: Counter, budget: number) => {
            target.failures += 1;
            target.remaining -= 1;
            if (target.remaining <= 0) {
                target.lockedUntil = Date.now() + 60_000;
                target.remaining = budget;
            }
        };
        miss(owned, 20);
        miss(state.accountCounter, 10);
    };

    return async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body
            ? (JSON.parse(String(init.body)) as Record<string, unknown>)
            : undefined;
        // `String(input)` keeps a `URL` object's serialised form, which is
        // absolute; comparing the raw string to a relative path only works by
        // accident. Strip everything up to the API prefix instead.
        const path =
            url
                .slice(url.indexOf("/api/v1/vault") + "/api/v1/vault".length)
                .split("?")[0] ?? "";
        state.calls.push(`${method} ${path}`);
        if (!state.signedIn)
            return respond({ code: "UNAUTHORIZED", message: "signed out" }, 401);

        if (path === "/status")
            return respond(
                state.vault
                    ? {
                          initialized: true,
                          entryCount: state.vault.entries.size,
                          vaultRevision: state.vault.entries.size,
                      }
                    : { initialized: false, entryCount: 0, vaultRevision: 0 },
            );
        if (path === "") {
            if (!state.vault)
                return respond(
                    { code: "VAULT_NOT_INITIALIZED", message: "none" },
                    404,
                );
            return respond({
                envelope: state.vault.envelope,
                index: {
                    vaultRevision: state.vault.entries.size,
                    entries: [...state.vault.entries.values()].map(
                        (entry) => entry as object,
                    ),
                },
                vaultRevision: state.vault.entries.size,
            });
        }
        if (path === "/entries/batch") {
            const ids = (body as { ids: string[] }).ids;
            return respond({
                entries: ids
                    .map((id) => state.vault?.entries.get(id))
                    .filter((entry) => !!entry),
                missing: [],
            });
        }
        if (path === "/settings") {
            // Mirrors `apps/worker/src/vault.ts`: the box is opaque and the
            // revision is what rejects a stale write.
            if (!state.vault)
                return respond(
                    { code: "VAULT_NOT_INITIALIZED", message: "none" },
                    404,
                );
            if (method === "GET")
                return respond({
                    box: state.vault.settings ?? null,
                    revision: state.vault.settings?.revision ?? 0,
                });
            const input = body as {
                ciphertext: string;
                nonce: string;
                baseRevision: number;
            };
            if (input.baseRevision !== (state.vault.settings?.revision ?? 0))
                return respond(
                    {
                        code: "SETTINGS_CONFLICT",
                        message: "Settings have changed elsewhere",
                    },
                    409,
                );
            state.vault.settings = {
                ciphertext: input.ciphertext,
                nonce: input.nonce,
                revision: input.baseRevision + 1,
            };
            return respond({ revision: state.vault.settings.revision });
        }
        if (path === "/lock-policy") {
            if (method === "GET") return respond({ policy: state.policy });
            state.policy = {
                followSession: true,
                idleMinutes: Number(
                    (body as { policy: { idleMinutes: number } }).policy
                        .idleMinutes,
                ),
                lockOnHidden: Boolean(
                    (body as { policy: { lockOnHidden: boolean } }).policy
                        .lockOnHidden,
                ),
            };
            return respond({ policy: state.policy });
        }
        if (path === "/security") {
            const device =
                new URL(url, "https://fixture.test").searchParams.get(
                    "device",
                ) ?? "";
            return respond({
                pin: {
                    // A registered browser without a record has no PIN to
                    // offer; registering is not the same as setting one.
                    configured: devicePin(state, device) !== undefined,
                    ...(await statusOf(state, device)),
                },
                runtime: runtimeOf(state, device),
            });
        }
        if (path === "/unlock" && method === "GET") {
            // The pre-check the unlock screen asks before it derives anything:
            // yes or no, never a row. Mirrors `apps/worker/src/vault.ts`.
            const device =
                new URL(url, "https://fixture.test").searchParams.get("device") ??
                "";
            return respond({ known: state.devices.has(device) });
        }
        if (path === "/unlock" && method === "POST") {
            const input = body as {
                account: string;
                device: string;
                marker?: string;
                torig?: CipherBox;
            };
            if (init?.headers && "x-auth-workers-session" in init.headers) {
                state.devices.set(input.account, {
                    device: input.account,
                    marker: input.marker!,
                    torig: input.torig!,
                    seenAt: Date.now(),
                });
                return respond({
                    device: state.devices.get(input.account),
                    runtime: runtimeOf(state, input.account),
                });
            }
            if (input.account !== input.device || !state.devices.has(input.account))
                return respond(
                    {
                        code: "ACCOUNT_MISMATCH",
                        message: "This password does not match the vault",
                    },
                    401,
                );
            const status = await statusOf(state, input.account);
            return respond({
                envelope: state.vault!.envelope,
                vaultId: state.vault!.envelope.vaultId,
                status: {
                    attemptsRemaining: status.attemptsRemaining,
                    lockedUntil: status.lockedUntil,
                    blocked: false,
                    tainted: false,
                },
                runtime: runtimeOf(state, input.account),
            });
        }
        if (path === "/unlock" && method === "PUT") {
            const input = body as {
                device: string;
                unlocked?: boolean;
                keep?: boolean;
                masterOnly?: boolean;
                openedAt?: number;
            };
            if (!state.devices.has(input.device))
                return respond(
                    { code: "DEVICE_UNKNOWN", message: "unknown" },
                    404,
                );
            state.unlock.set(input.device, {
                unlocked: input.unlocked ?? true,
                keeper: input.keep ?? true,
                masterOnly: input.masterOnly ?? false,
                openedAt: input.openedAt ?? Date.now(),
            });
            return respond(runtimeOf(state, input.device));
        }
        if (path === "/pin" && method === "POST") {
            const { device, tag } = body as { device: string; tag: string };
            if (!state.devices.has(device))
                return respond(
                    { code: "PIN_NOT_CONFIGURED", message: "none" },
                    404,
                );
            const owned = await counter(state, device);
            if (
                owned.lockedUntil > Date.now() ||
                state.accountCounter.lockedUntil > Date.now() ||
                owned.remaining <= 0 ||
                state.accountCounter.remaining <= 0
            )
                return respond(
                    {
                        code: "PIN_LOCKED",
                        message: "locked",
                        lockedUntil: Math.max(
                            owned.lockedUntil,
                            state.accountCounter.lockedUntil,
                        ),
                    },
                    429,
                );
            const box = state.pins.get(`${device}:${tag}`);
            if (!box) {
                spend(device, false);
                return respond(
                    {
                        code: "PIN_INVALID",
                        message: "incorrect",
                        attemptsRemaining: Math.min(
                            state.deviceCounters.get(device)!.remaining,
                            state.accountCounter.remaining,
                        ),
                    },
                    401,
                );
            }
            if (box.blocked)
                return respond(
                    { code: "PIN_BLOCKED", message: "blocked" },
                    403,
                );
            const answer = box.gen;
            state.pins.set(`${device}:${tag}`, {
                ...box,
                gen: await nextGen(box.gen, box.ciphertext),
            });
            spend(device, true);
            return respond({ ...box, gen: answer });
        }
        if (path === "/pin" && method === "PUT") {
            const { device, name, torig, pin } = body as {
                device: string;
                name: string;
                torig: CipherBox;
                pin: VaultPinBox;
            };
            if (!state.devices.has(device))
                return respond(
                    { code: "PIN_NOT_CONFIGURED", message: "none" },
                    404,
                );
            state.devices.set(device, {
                ...state.devices.get(device)!,
                torig,
            });
            const previous = devicePin(state, device);
            if (pin.tag !== name)
                return respond(
                    { code: "PIN_TAG_MISMATCH", message: "name" },
                    400,
                );
            state.pins.set(`${device}:${name}`, pin);
            pinIndex.set(device, name);
            if (previous && previous.name !== name)
                state.pins.delete(`${device}:${previous.name}`);
            spend(device, true);
            return respond({
                ...(await statusOf(state, device)),
                kdf: { salt: pin.salt, iterations: pin.iterations },
                box: pin,
            });
        }
        if (path === "/pin" && method === "DELETE") {
            const { device, name } = body as { device: string; name: string };
            state.pins.delete(`${device}:${name}`);
            pinIndex.delete(device);
            return respond(await statusOf(state, device));
        }
        if (path === "/envelope" && method === "PATCH") {
            const input = body as { envelope: VaultEnvelope; baseVaultId: string };
            if (!state.vault) return respond({ code: "NONE", message: "none" }, 404);
            if (state.vault.envelope.vaultId !== input.baseVaultId)
                return respond(
                    { code: "ENVELOPE_CONFLICT", message: "conflict" },
                    409,
                );
            state.vault.envelope = input.envelope;
            return respond({ vaultId: input.envelope.vaultId });
        }
        return respond({ code: "NOT_FOUND", message: path }, 404);
    };
}

export const entryOtp = {
    issuer: "Fixture",
    account: "fixture@test.invalid",
    secret: "JBSWY3DPEHPK3PXP",
    type: "totp" as const,
    digits: 6,
    period: 30,
    algorithm: "SHA1" as const,
};

/** A vault with one entry, built with the real crypto, so ids and AAD match. */
export async function seededVault(password: string) {
    const envelope = await createVaultEnvelope(password);
    const { unwrapVaultKey } = await import(
        "../../src/services/auth-workers/vault/crypto"
    );
    const key = await unwrapVaultKey(password, envelope);
    const id = crypto.randomUUID();
    const encrypted = await encryptEntry(
        {
            ...entryOtp,
            id,
            sourceId: "kv",
            syncWithEnte: false,
            syncState: "local-only",
            origin: "kv",
            createdAt: 1,
            updatedAt: 2,
        },
        envelope.vaultId,
        1,
        key,
    );
    key.fill(0);
    return {
        vault: {
            envelope,
            entries: new Map([
                [id, { id, revision: 1, updatedAt: Date.now(), ...encrypted }],
            ]),
            providers: [],
        } satisfies FakeVault,
    };
}

export const memoryStorage = () => {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
        clear: () => store.clear(),
        key: (index: number) => [...store.keys()][index] ?? null,
        get length() {
            return store.size;
        },
        raw: store,
    };
};
