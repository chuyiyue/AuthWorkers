import { useSyncExternalStore } from "react";
import {
    onUnlockChange,
    vaultUnlockedAt,
    type UnlockedAt,
} from "./vault-session";

/**
 * Subscribes a screen to "is the vault unlocked". Only the unlocked timestamp is
 * published: the password itself is never part of a rendered value, and a
 * component that needs it asks the session module for it at call time.
 */
const subscribe = (onChange: () => void) => onUnlockChange(onChange);

const serverSnapshot = (): UnlockedAt => null;

export const useVaultSession = (): UnlockedAt =>
    useSyncExternalStore(subscribe, vaultUnlockedAt, serverSnapshot);
