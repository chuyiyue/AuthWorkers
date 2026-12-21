import { t } from "i18next";

/**
 * Sync state as a bubble with numbers, never as text that replaces a button.
 *
 * Round three said "对同一个按钮做变形，文案还会变，很难看" — the sync button
 * changed its own label while it worked, so the button moved, the text jumped and
 * there was no way to see how much had been done. Now the button keeps one fixed
 * label and one fixed box, and everything about the sync — which state it is in,
 * how many codes, when it ran — lives in this bubble next to it.
 *
 * The three states are the three things a user can act on:
 *
 * - `syncing`: a pulsing dot and a count of what has been processed so far;
 * - `synced`: a filled dot, the time of the last run and, when the source has
 *   codes, how many came from it;
 * - `failed`: a red dot and a one-word reason. The long explanation stays on the
 *   row's tooltip, because a bubble that wraps stops being a bubble.
 */
export type SyncBubbleState = "syncing" | "synced" | "failed";

export interface SyncSummary {
    state: SyncBubbleState;
    /** How many codes this source has, when that is known. */
    count?: number;
    /** When the last successful run finished. */
    at?: number;
}

const colors: Record<SyncBubbleState, string> = {
    syncing: "#f79009",
    synced: "#12b76a",
    failed: "#f04438",
};

const labels: Record<SyncBubbleState, string> = {
    syncing: "aw_sync_state_syncing",
    synced: "aw_sync_state_synced",
    failed: "aw_sync_state_failed",
};

/**
 * The bubble's text: state, then count, then time, each on its own line so the
 * bubble keeps one width instead of reflowing as numbers change length.
 */
export const syncBubbleText = (summary: SyncSummary): string[] => {
    const lines = [t(labels[summary.state])];
    if (summary.state == "syncing")
        lines.push(t("aw_sync_count_syncing", { count: summary.count ?? 0 }));
    else if (summary.state == "synced" && summary.count !== undefined)
        lines.push(t("aw_sync_count_synced", { count: summary.count }));
    if (summary.at !== undefined)
        lines.push(
            summary.state == "failed"
                ? t("aw_sync_time_failed", { time: clockTime(summary.at) })
                : t("aw_sync_time_synced", { time: clockTime(summary.at) }),
        );
    return lines;
};

/**
 * `HH:MM` in the reader's own timezone. A full date is noise on a row that is
 * being scanned; the tooltip carries the exact stamp for the same value.
 */
export const clockTime = (at: number): string => {
    const date = new Date(at);
    return `${String(date.getHours()).padStart(2, "0")}:${String(
        date.getMinutes(),
    ).padStart(2, "0")}`;
};

/** The same instant, spelled out, for the row's tooltip. */
export const fullStamp = (at: number): string => new Date(at).toLocaleString();

export const syncBubbleColor = (state: SyncBubbleState): string => colors[state];

/**
 * What the sync button does, which is the source's mode: mirroring sources are
 * copied into the vault on demand, display-only ones have nothing to copy.
 */
export const syncActionKey = (mode: "display" | "mirror") =>
    mode == "mirror" ? "aw_datasource_mirror_now" : "aw_datasource_sync_display";
