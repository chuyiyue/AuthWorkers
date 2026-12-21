import type { VaultKV } from "../../src/vault";

/**
 * An in-memory KV shaped like the binding the deployment uses: one key, one
 * string, no CAS. Shared by the security tests so every file does not grow its
 * own copy; nothing here is a secret and no request leaves the process.
 */
export function memoryKV() {
    const store = new Map<string, string>();
    const getOne = (key: string, type?: string) => {
        const value = store.get(key);
        return value === undefined
            ? null
            : type === "json"
              ? (JSON.parse(value) as unknown)
              : value;
    };
    /** Set by a test that wants the next read of one key to throw. */
    let failRead: string | undefined;
    let failWrite: string | undefined;
    const AUTH_KV: VaultKV = {
        get: (async (key: string | string[], type?: string) => {
            if (!Array.isArray(key) && key === failRead) {
                failRead = undefined;
                throw new Error("Synthetic KV read failure");
            }
            return Array.isArray(key)
                ? new Map(key.map((id) => [id, getOne(id, type)]))
                : getOne(key, type);
        }) as VaultKV["get"],
        put: async (key, value) => {
            if (key === failWrite) {
                failWrite = undefined;
                throw new Error("Synthetic KV write failure");
            }
            if (typeof value !== "string") throw new Error("Expected text");
            store.set(key, value);
        },
        delete: async (key) => {
            store.delete(key);
        },
    };
    return {
        AUTH_KV,
        store,
        json: (key: string) => JSON.parse(store.get(key) ?? "null") as unknown,
        failNextReadOf: (key: string) => {
            failRead = key;
        },
        failNextWriteOf: (key: string) => {
            failWrite = key;
        },
    };
}

/** Canonical base64 of `bytes` zero bytes, so lengths match the contract. */
export const zeros = (bytes: number) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes).fill(0)));
