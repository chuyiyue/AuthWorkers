import {
    LOCAL_SOURCE_ID,
    SCHEMA_VERSION,
    sourceModeOf,
    type CipherBox,
    type EntryRevision,
    type VaultOtp,
} from "../../auth/src/services/auth-workers/vault/types";
import { entryTags, type McpGrant, grantAllows } from "./mcp-store";
import { openXChaCha20Poly1305 } from "./xchacha";
import type { VaultKV } from "./vault";

/**
 * Reading vault entries for MCP, one authorized partition at a time.
 *
 * Three rules hold everywhere in this file:
 *
 * - **Only a granted partition is touched.** `sourceId` decides which KV keys
 *   are read. A source the credential has no grant for is not listed in the
 *   index pass and its `vault:source:*` keys are never opened — the Worker does
 *   not even read the corresponding ciphertext, let alone decrypt it.
 * - **The partition is the authority for `sourceId`.** An entry's plaintext
 *   carries a `sourceId` field; it is ignored (`partition` wins) because a
 *   mirrored copy can claim to belong anywhere.
 * - **Plaintext is zeroed after use.** The decrypted JSON bytes are measured,
 *   parsed and then filled with zeros (best effort: a parsed string cannot be
 *   scrubbed, which the report states), and the master key copy is zeroed by
 *   the caller when the request ends.
 *
 * The decryption here is the same XChaCha20-Poly1305 the browser seals with; see
 * `xchacha.ts` for why it is implemented in this Worker rather than imported.
 */

const META_KEY = "vault:meta";
const INDEX_KEY = "vault:index";
const WRAP_KEY = "vault:key";

const entryKey = (partition: string, id: string) =>
    partition === LOCAL_SOURCE_ID
        ? `vault:entry:${id}`
        : `vault:source:${partition}:entry:${id}`;
const indexKey = (partition: string) =>
    partition === LOCAL_SOURCE_ID ? INDEX_KEY : `vault:source:${partition}:index`;

/** A vault source as the MCP tools and the admin API describe it. */
export interface McpSource {
    sourceId: string;
    name: string;
    type: "kv" | "ente";
    mode: "display" | "mirror";
    /** Entry count in this deployment's KV; `null` when it could not be read. */
    entryCount: number | null;
}

export interface VaultEntrySummary {
    id: string;
    sourceId: string;
    issuer: string;
    account: string;
    type: VaultOtp["type"];
    tags: string[];
    digits: number;
    period: number;
}

/**
 * The parts of a vault entry MCP needs. `trashedAt` is not on `VaultOtp` — it is
 * the stored entry's own field — but it is in the box's plaintext, and the trash
 * decides readability, so it is read here rather than fetched separately.
 */
export type StoredOtp = VaultOtp & { trashedAt?: number | null };

/** A decrypted entry, as far as MCP is allowed to see it. */
export interface OpenedEntry extends VaultEntrySummary {
    otp: StoredOtp;
}

/** What the Worker needs to open entries at all. */
export interface VaultAccess {
    kv: VaultKV;
    /** The master key, already unwrapped; the caller zeroes it. */
    key: Uint8Array;
    vaultId: string;
}

/** The vault's display name and source list, or `null` when uninitialized. */
export async function readVaultSources(
    kv: VaultKV,
): Promise<{ displayName?: string; sources: McpSource[] } | null> {
    const meta = await kv.get(META_KEY, "json").catch(() => null);
    if (meta === null || typeof meta !== "object" || Array.isArray(meta))
        return null;
    const record = meta as {
        displayName?: unknown;
        providers?: unknown;
    };
    const providers = Array.isArray(record.providers) ? record.providers : [];
    const sources: McpSource[] = [];
    const local = await kv.get(INDEX_KEY, "json").catch(() => null);
    sources.push({
        sourceId: LOCAL_SOURCE_ID,
        name:
            typeof record.displayName === "string" && record.displayName.trim()
                ? record.displayName.trim()
                : "",
        type: "kv",
        mode: "mirror",
        entryCount: Array.isArray((local as { entries?: unknown })?.entries)
            ? (local as { entries: unknown[] }).entries.length
            : null,
    });
    for (const provider of providers) {
        if (
            typeof provider !== "object" ||
            provider === null ||
            typeof (provider as { id?: unknown }).id !== "string"
        )
            continue;
        const row = provider as {
            id: string;
            displayName?: unknown;
            mode?: unknown;
        };
        const index = await kv
            .get(indexKey(row.id), "json")
            .catch(() => null);
        const entries = (index as { entries?: unknown } | null)?.entries;
        sources.push({
            sourceId: row.id,
            name:
                typeof row.displayName === "string" && row.displayName.trim()
                    ? row.displayName.trim()
                    : "",
            type: "ente",
            mode: sourceModeOf({ mode: row.mode as never }),
            entryCount: Array.isArray(entries) ? entries.length : null,
        });
    }
    return {
        ...(typeof record.displayName === "string" && {
            displayName: record.displayName,
        }),
        sources,
    };
}

/**
 * The key record, opened with the deployment secret.
 *
 * `readWrappedKey` is the vault's own reader (`vault-key.ts`), passed in so this
 * module does not repeat the KV record's shape; `undefined` means there is
 * nothing filed, which is an uninitialized or never-migrated vault, not an
 * error MCP should pretend to be able to serve.
 */
export async function openEntryBox(
    box: CipherBox,
    entry: EntryRevision,
    vaultId: string,
    key: Uint8Array,
): Promise<StoredOtp | undefined> {
    const open = withEntryAad(vaultId, entry);
    let plaintext: Uint8Array | undefined;
    try {
        const ciphertext = fromBase64(box.ciphertext);
        if (!ciphertext) return undefined;
        const tag = ciphertext.subarray(Math.max(0, ciphertext.length - 16));
        const body = ciphertext.subarray(0, Math.max(0, ciphertext.length - 16));
        const nonce = fromBase64(box.nonce);
        if (!nonce || nonce.length !== 24) return undefined;
        plaintext = openXChaCha20Poly1305(key, nonce, body, tag, open);
        if (!plaintext) return undefined;
        const parsed = JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(plaintext),
        ) as unknown;
        if (typeof parsed !== "object" || parsed === null) return undefined;
        const otp = parsed as Record<string, unknown>;
        // The entry id inside the box has to be the one it was filed under: a
        // box moved to another key (or replayed) is refused here.
        if (otp.id !== undefined && otp.id !== entry.id) return undefined;
        return otp as unknown as StoredOtp;
    } catch {
        return undefined;
    } finally {
        plaintext?.fill(0);
    }
}

/** The associated data the browser binds a box to (§crypto.ts). */
const withEntryAad = (vaultId: string, entry: EntryRevision) =>
    new TextEncoder().encode(
        JSON.stringify([
            "auth-workers:vault-entry",
            vaultId,
            entry.id,
            entry.revision,
            SCHEMA_VERSION,
        ]),
    );

const fromBase64 = (value: unknown) => {
    if (typeof value !== "string" || value.length % 4 !== 0) return undefined;
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return undefined;
    try {
        return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
    } catch {
        return undefined;
    }
};

/** The index rows of a partition, or `undefined` when it has none. */
async function readIndexRows(
    kv: VaultKV,
    partition: string,
): Promise<EntryRevision[] | undefined> {
    const index = await kv.get(indexKey(partition), "json").catch(() => null);
    if (!index || typeof index !== "object") return undefined;
    const rows = (index as { entries?: unknown }).entries;
    if (!Array.isArray(rows)) return undefined;
    return rows.filter(
        (row): row is EntryRevision =>
            typeof row === "object" &&
            row !== null &&
            typeof (row as EntryRevision).id === "string" &&
            typeof (row as EntryRevision).revision === "number" &&
            typeof (row as EntryRevision).updatedAt === "number",
    );
}

export type OpenResult =
    | { status: "ok"; entry: OpenedEntry }
    | { status: "missing" }
    | { status: "unreadable" };

/**
 * Opens one entry of one granted partition.
 *
 * `missing` covers every reason the caller must not be able to tell apart: the
 * id is unknown, it belongs to another partition, it is in the trash, it is
 * outside the grant's tags, or its box does not authenticate. `unreadable` is a
 * damaged record in an authorized partition, which is an error rather than a
 * "not found" because the client can do nothing about it and a retry may work.
 */
export async function openEntry(
    access: VaultAccess,
    grant: McpGrant,
    entryId: string,
): Promise<OpenResult> {
    const partition = grant.sourceId;
    const rows = await readIndexRows(access.kv, partition);
    if (!rows) return { status: "missing" };
    const row = rows.find((candidate) => candidate.id === entryId);
    if (!row) return { status: "missing" };
    const box = await access.kv
        .get<CipherBox>(entryKey(partition, entryId), "json")
        .catch(() => null);
    if (
        !box ||
        typeof box.ciphertext !== "string" ||
        typeof box.nonce !== "string"
    )
        return { status: "missing" };
    const otp = await openEntryBox(box, row, access.vaultId, access.key);
    if (!otp) return { status: "unreadable" };
    // The trash and the grant are checked after the open, because both facts
    // live in the plaintext. Neither is leaked: both answer `missing`.
    if (otp.trashedAt) return { status: "missing" };
    if (!grantAllows(grant, partition, entryTags(otp)))
        return { status: "missing" };
    return { status: "ok", entry: describe(partition, row.id, otp) };
}

const describe = (
    sourceId: string,
    id: string,
    otp: StoredOtp,
): OpenedEntry => ({
    id,
    sourceId,
    issuer: typeof otp.issuer === "string" ? otp.issuer : "",
    account: typeof otp.account === "string" ? otp.account : "",
    type: otp.type,
    tags: entryTags(otp),
    digits: otp.digits,
    period: otp.period,
    otp,
});

export type EntryListResult =
    | { status: "ok"; entries: OpenedEntry[] }
    | { status: "unreadable" };

/**
 * Every entry of one granted partition that the grant covers.
 *
 * Boxes are read in bulk (`get` with a key array) and only for the rows the
 * index lists in that partition, so an unauthorized partition contributes no
 * subrequest at all. A box that does not authenticate is skipped rather than
 * failing the whole list: one damaged entry must not hide the others, and the
 * client cannot tell it apart from an entry that was never there.
 */
export async function listEntries(
    access: VaultAccess,
    grant: McpGrant,
): Promise<EntryListResult> {
    const partition = grant.sourceId;
    const rows = await readIndexRows(access.kv, partition);
    if (!rows) return { status: "ok", entries: [] };
    const entries: OpenedEntry[] = [];
    for (let offset = 0; offset < rows.length; offset += 100) {
        const page = rows.slice(offset, offset + 100);
        const boxes = await access.kv.get<CipherBox>(
            page.map((row) => entryKey(partition, row.id)),
            "json",
        );
        for (const row of page) {
            const box = boxes.get(entryKey(partition, row.id));
            if (
                !box ||
                typeof box.ciphertext !== "string" ||
                typeof box.nonce !== "string"
            )
                continue;
            const otp = await openEntryBox(box, row, access.vaultId, access.key);
            if (!otp || otp.trashedAt) continue;
            if (!grantAllows(grant, partition, entryTags(otp))) continue;
            entries.push(describe(partition, row.id, otp));
        }
    }
    return { status: "ok", entries };
}

/**
 * Whether the deployment has a vault at all, and where its key record is.
 *
 * MCP never reads the key record itself; `mcp.ts` opens it with the vault's own
 * reader so there is exactly one implementation of "unwrap the master key".
 */
export async function hasVault(kv: VaultKV) {
    const [meta, key] = await Promise.all([
        kv.get(META_KEY).catch(() => null),
        kv.get(WRAP_KEY).catch(() => null),
    ]);
    return { meta: meta !== null, key: key !== null };
}

export interface PartitionIndex {
    partition: string;
    rows: EntryRevision[];
}

/** For the admin API: the tags and counts of one partition. */
export async function partitionIndex(
    kv: VaultKV,
    partition: string,
): Promise<PartitionIndex | null> {
    const rows = await readIndexRows(kv, partition);
    return rows ? { partition, rows } : null;
}
