import { t } from "i18next";
import type { ChipTone } from "./ui";

/**
 * Sync state as a bubble with numbers, never as text that replaces a button.
 *
 * Roye 2026-12-22 17:24 said it twice: 「状态不要显示纯文字」 and the right edge
 * of the card must not be empty. So the state is a chip on the row's trailing
 * line — colour, a short word and the numbers that belong to it — and the
 * button beside it keeps one fixed label while it works.
 *
 * The four states are the four things a user can act on:
 *
 * - `syncing`: a pulsing dot and a count of what has been processed so far;
 * - `synced`: a filled dot, how many codes the source has and when it last ran;
 * - `pending`: the source has not run in this tab, so it waits for the button —
 *   a neutral dot, the last run's time if the vault remembers one;
 * - `failed`: a red dot and a short reason.
 *
 * `pending` exists because opening a page no longer syncs: a row that showed a
 * green `synced` before the user pressed anything would be claiming a run that
 * did not happen.
 */
export type SyncBubbleState = "syncing" | "synced" | "pending" | "failed";

export interface SyncSummary {
    state: SyncBubbleState;
    /** How many codes this source has, when that is known. */
    count?: number;
    /** When the last run finished. */
    at?: number;
}

const labels: Record<SyncBubbleState, string> = {
    syncing: "aw_sync_state_syncing",
    synced: "aw_sync_state_synced",
    pending: "aw_sync_state_pending",
    failed: "aw_sync_state_failed",
};

/** `HH:MM` in the reader's own timezone. A full date is noise on a row that is
 * being scanned; the chip's tooltip carries the exact stamp. */
export const clockTime = (at: number): string => {
    const date = new Date(at);
    return `${String(date.getHours()).padStart(2, "0")}:${String(
        date.getMinutes(),
    ).padStart(2, "0")}`;
};

/** The same instant, spelled out, for the row's tooltip. */
export const fullStamp = (at: number): string => new Date(at).toLocaleString();

/**
 * The bubble's label: state, then the count, then the time, joined the way the
 * chip reads. On a phone the time is dropped by the caller, because a 390 px
 * row has room for a state and a number and not for three things.
 */
export const syncChipLabel = (
    summary: SyncSummary,
    { withTime = true }: { withTime?: boolean } = {},
): string => {
    // A pending source has not run in this tab; the time it shows is the last
    // run the vault remembers, so the chip names that run rather than claiming
    // the source is behind.
    if (summary.state === "pending")
        return summary.at === undefined
            ? t("aw_sync_state_pending")
            : `${t("aw_sync_state_pending")} · ${t("aw_sync_time_pending", {
                  time: clockTime(summary.at),
              })}`;
    const parts = [t(labels[summary.state])];
    if (summary.state == "syncing")
        parts.push(t("aw_sync_count_syncing", { count: summary.count ?? 0 }));
    else if (summary.state == "synced" && summary.count !== undefined)
        parts.push(t("aw_sync_count_synced", { count: summary.count }));
    if (withTime && summary.at !== undefined)
        parts.push(
            summary.state == "failed"
                ? t("aw_sync_time_failed", { time: clockTime(summary.at) })
                : t("aw_sync_time_synced", { time: clockTime(summary.at) }),
        );
    return parts.join(" · ");
};

/** What the sync button does, which is the source's mode: mirroring sources are
 * copied into the vault on demand, display-only ones have nothing to copy. */
export const syncActionKey = (mode: "display" | "mirror") =>
    mode == "mirror" ? "aw_datasource_mirror_now" : "aw_datasource_sync_display";

/**
 * The bubble's colour, which is the same story as the word: a finished run is
 * green, a running one is amber, a waiting one is neutral — it is not a
 * warning — and a failed one is red.
 */
export const chipTone = (state: SyncBubbleState): ChipTone =>
    state == "synced"
        ? "success"
        : state == "syncing"
          ? "warning"
          : state == "pending"
            ? "neutral"
            : "critical";
