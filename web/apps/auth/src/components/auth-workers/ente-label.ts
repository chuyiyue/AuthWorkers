import { t } from "i18next";

/**
 * The label this app shows for an Ente source.
 *
 * Ente Cloud is somebody else's account: there is no display name to change
 * there and this app does not write to it. What the user can rename is what this
 * app shows, and that belongs with the rest of their preferences — in the vault,
 * encrypted, so it follows the account to another browser instead of staying in
 * the one where it was typed.
 */
export interface EnteLabel {
    name: string;
    note: string;
}

/** What the stored settings say for this source, with sensible defaults. */
export const enteLabelFrom = (settings: {
    sourceLabels?: Record<string, { name?: string; note?: string }>;
}): EnteLabel => {
    const stored = settings.sourceLabels?.["ente"];
    return {
        name: stored?.name || t("aw_datasource_ente_name"),
        note: stored?.note ?? "",
    };
};
