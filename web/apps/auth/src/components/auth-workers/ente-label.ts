import { t } from "i18next";

import { upstreamProductURL } from "./brand";

/**
 * The official Ente Auth web client. A passkey second factor has to be
 * completed on an Ente origin, so screens that cannot finish it here link to
 * the real client instead of pretending the sign-in can be done locally.
 */
export const enteAuthWebURL = upstreamProductURL;

/**
 * The label this app shows for the Ente source.
 *
 * Ente Cloud is somebody else's account: there is no display name to change
 * there and this app does not write to it. What the user can rename is what this
 * browser shows, so it lives here and the data source screen says so.
 */
const storageKey = "aw-ente-source-label";

export interface EnteLabel {
    name: string;
    note: string;
}

/** The stored label, or `undefined` when the user has not renamed it. */
export const readEnteLabel = (): EnteLabel | undefined => {
    try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return undefined;
        const parsed = JSON.parse(raw) as Partial<EnteLabel>;
        return {
            name: parsed.name || t("aw_datasource_ente_name"),
            note: parsed.note ?? "",
        };
    } catch {
        return undefined;
    }
};

export const writeEnteLabel = (label: EnteLabel) => {
    try {
        localStorage.setItem(storageKey, JSON.stringify(label));
    } catch {
        // Private-mode storage can refuse the write; the screen has already
        // told the user the name is kept in this browser only.
    }
};
