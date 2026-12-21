/**
 * What this browser deletes, and the one upstream record it leaves alone.
 *
 * Roye 02:18 drew the line: the vault's state — the lock policy, whether it is
 * open, the PIN box, the device record, the attempt counters, the device marker
 * — lives in KV and follows the account. A browser keeps no vault state at all,
 * and nothing here writes any.
 *
 * One record is not the vault's: `auth-workers:ente-session:<vault>:<source>`,
 * written only while Ente session sync is switched off so the binding can be
 * read between reloads. It is ciphertext under the vault key and it is upstream
 * Ente behaviour, so `purgeLegacyVaultStorage` leaves it alone.
 *
 * Everything the previous version wrote is removed here, on first load and on
 * sign-out: the sealed-key half in `sessionStorage`, its IndexedDB wrapping key,
 * the local device seed and marker, the local lock policy and the local PIN
 * leftovers.
 */

/** Keys any version of this app wrote for the vault and no longer uses. */
const retiredKeys = [
    "auth-workers:vault-session:v1",
    "auth-workers:vault-lock-policy:v1",
    // Written by the version between the local and the KV design; the marker is
    // derived from the account key now, so the seed has no job left.
    "auth-workers:device-seed",
];

/** Prefixes retired wholesale, for material stored per vault. */
const retiredPrefixes = [
    "auth-workers:vault-unlock:",
    "auth-workers:vault-device:",
    "auth-workers:vault-pin:",
];

const dbName = "auth-workers-vault";

const dropLocal = () => {
    for (const key of retiredKeys) localStorage.removeItem(key);
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && retiredPrefixes.some((prefix) => key.startsWith(prefix)))
            localStorage.removeItem(key);
    }
};

/**
 * Removes what the previous design wrote. Safe to call on every load: it is
 * a handful of no-ops when there is nothing to delete.
 */
export function purgeLegacyVaultStorage() {
    try {
        dropLocal();
    } catch {
        // Storage can be unavailable; nothing to purge then either.
    }
    try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const key = sessionStorage.key(i);
            if (
                key &&
                (retiredKeys.includes(key) ||
                    retiredPrefixes.some((prefix) => key.startsWith(prefix)))
            )
                sessionStorage.removeItem(key);
        }
    } catch {
        // Same.
    }
    if (typeof indexedDB !== "undefined")
        indexedDB.deleteDatabase(dbName);
}

/**
 * Sign-out: nothing of ours is stored, so this only clears leftovers from the
 * versions that did store something. It runs on every sign-out so an upgraded
 * browser cannot keep a stale key around.
 */
export function forgetDevice() {
    purgeLegacyVaultStorage();
}
