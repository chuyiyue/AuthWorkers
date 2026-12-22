import { LOCAL_SOURCE_ID, type VaultOtp } from "../vault/types";
import { decode, fingerprint, type SyncRow } from "./engine";
import type { DecodedPull } from "./pull";

type Advice = "keep" | "candidate" | "review";
interface HealthRow {
    id: string;
    sourceId: string;
    trashed: boolean;
    createdAt?: number | undefined;
    updatedAt: number;
    advice: Advice;
    copy?: boolean;
    referenced?: boolean;
    hasEnteEntityId?: boolean;
}

interface HealthGroup {
    issuer: string;
    account: string;
    rows: HealthRow[];
}

function groupByCode<T>(items: readonly T[], otp: (item: T) => VaultOtp) {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const key = fingerprint(otp(item));
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
    }
    return groups;
}

const summarize = (total: number, trashed: number, groups: HealthGroup[]) => ({
    total,
    trashed,
    duplicates: groups.length,
    extra: groups.reduce((sum, group) => sum + group.rows.length - 1, 0),
    groups,
});

type HealthSource = { sourceId: string; name: string };
type SourceResult = HealthSource &
    (
        | { status: "unbound" | "expired" | "error" }
        | {
              status: "ok" | "partial";
              summary: ReturnType<typeof summarize>;
              unreadable: number;
              cross: {
                  kvMany: number;
                  enteMany: number;
                  bothMany: number;
                  one: number;
              };
          }
    );

const label = ({ issuer, account }: VaultOtp) => ({ issuer, account });

export async function inspectDataHealth(
    rows: readonly SyncRow[],
    sources: readonly HealthSource[],
    read: (id: string) => Promise<DecodedPull | "unbound" | "expired">,
) {
    const entries = rows.map(({ entry }) => entry);
    const referenced = new Set(
        entries.map(({ syncSourceEntry }) => syncSourceEntry),
    );
    const kvGroups = groupByCode(entries, (entry) => entry);
    const kv = summarize(
        entries.length,
        entries.filter((entry) => entry.trashedAt != null).length,
        [...kvGroups.values()]
            .filter((group) => group.length > 1)
            .map((group) => {
                group.sort(
                    (a, b) =>
                        Number(Boolean(b.enteEntityId)) -
                            Number(Boolean(a.enteEntityId)) ||
                        b.updatedAt - a.updatedAt ||
                        Number(a.trashedAt != null) -
                            Number(b.trashedAt != null) ||
                        a.createdAt - b.createdAt ||
                        a.id.localeCompare(b.id),
                );
                return {
                    ...label(group[0]!),
                    rows: group.map((entry, index): HealthRow => {
                        const protectedRow =
                            referenced.has(entry.id) ||
                            Boolean(entry.retiredEnteLinks?.length);
                        return {
                            id: entry.id.slice(0, 8),
                            sourceId: entry.sourceId ?? LOCAL_SOURCE_ID,
                            trashed: entry.trashedAt != null,
                            createdAt: entry.createdAt,
                            updatedAt: entry.updatedAt,
                            hasEnteEntityId: Boolean(entry.enteEntityId),
                            copy: Boolean(entry.syncSourceEntry),
                            referenced: protectedRow,
                            advice: protectedRow
                                ? "review"
                                : index === 0
                                  ? "keep"
                                  : "candidate",
                        };
                    }),
                };
            }),
    );

    const ente: SourceResult[] = [];
    for (const source of sources) {
        try {
            const result = await read(source.sourceId);
            if (typeof result === "string") {
                ente.push({ ...source, status: result });
                continue;
            }
            const remotes = groupByCode(
                result.live.map((record) => ({ record, ...decode(record) })),
                ({ otp }) => otp,
            );
            const cross = { kvMany: 0, enteMany: 0, bothMany: 0, one: 0 };
            const groups: HealthGroup[] = [];
            for (const [key, group] of remotes) {
                const local = kvGroups.get(key)?.length ?? 0;
                if (local > 0) {
                    const category =
                        local > 1
                            ? group.length > 1
                                ? "bothMany"
                                : "kvMany"
                            : group.length > 1
                              ? "enteMany"
                              : "one";
                    cross[category]++;
                }
                if (group.length < 2) continue;
                const known = group.every(
                    ({ record }) => record.createdAt !== undefined,
                );
                group.sort(
                    (a, b) =>
                        (a.record.createdAt ?? Infinity) -
                            (b.record.createdAt ?? Infinity) ||
                        a.record.id.localeCompare(b.record.id),
                );
                groups.push({
                    ...label(group[0]!.otp),
                    rows: group.map(({ record, trashed }, index) => ({
                        id: record.id.slice(0, 8),
                        sourceId: source.sourceId,
                        createdAt:
                            record.createdAt === undefined
                                ? undefined
                                : Math.floor(record.createdAt / 1000),
                        updatedAt: Math.floor(record.version / 1000),
                        trashed,
                        advice: !known
                            ? "review"
                            : index === 0
                              ? "keep"
                              : "candidate",
                    })),
                });
            }
            ente.push({
                ...source,
                status: result.counts.failed ? "partial" : "ok",
                unreadable: result.counts.failed,
                summary: summarize(
                    result.counts.pulled - result.counts.removed,
                    result.counts.trash,
                    groups,
                ),
                cross,
            });
        } catch {
            ente.push({ ...source, status: "error" });
        }
    }
    return { kv, ente };
}

export type DataHealth = Awaited<ReturnType<typeof inspectDataHealth>>;
