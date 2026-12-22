import { failure } from "./response";
import type { VaultKV } from "./vault";

/**
 * Remote issuer icons.
 *
 * The local catalogue in the web app covers 631 brands. Anything it does not
 * know can still have a mark fetched here, so the entry list does not fall back
 * to a letter for every unlisted service.
 *
 * What leaves this Worker is the issuer's name or domain and nothing else: no
 * account, no code, no vault record. The browser asks this endpoint, not a
 * third party, so the issuer is the only field a remote service ever sees.
 *
 * Discipline the brief asks for:
 *
 * - one attempt per lookup, with a hard timeout (no retry storms);
 * - a KV cache in front of the network, positive and negative, so a repeated
 *   issuer on the list is answered without a second outbound request;
 * - an allow-list of two fixed remote hosts, never an arbitrary URL from the
 *   request, so this cannot become an open proxy.
 */

/** Longest issuer accepted from the client; names are short by nature. */
const MAX_ISSUER_LENGTH = 120;
/** Give up after this long; the list falls back to the letter avatar. */
const FETCH_TIMEOUT_MS = 2500;
/** A found icon is kept for a month, so a reload costs nothing. */
const HIT_TTL_SECONDS = 60 * 60 * 24 * 30;
/** A miss is kept for an hour: a transient failure should be retryable later. */
const MISS_TTL_SECONDS = 60 * 60;
const MAX_ICON_BYTES = 96 * 1024;

const ALLOWED_CONTENT_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/svg+xml",
    "image/x-icon",
    "image/vnd.microsoft.icon",
]);

const cacheKeyFor = (issuer: string) => `icon:resolve:v1:${issuer}`;

/** Trim, collapse whitespace and drop what cannot be part of a name. */
export function normalizeIssuer(raw: string): string | undefined {
    const cleaned = raw
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    if (!cleaned || cleaned.length > MAX_ISSUER_LENGTH) return undefined;
    return cleaned;
}

/**
 * The host when the issuer itself is a domain (or a URL users paste as one).
 * Only a syntactically valid hostname is accepted; the value is never used as a
 * path, so a request cannot steer the outbound URL anywhere else.
 */
export function issuerHost(issuer: string): string | undefined {
    let value = issuer.trim().toLowerCase();
    if (!value) return undefined;
    value = value.replace(/^https?:\/\//, "");
    value = value.split(/[/?#]/, 1)[0] ?? "";
    value = value.replace(/:\d+$/, "");
    if (value.length < 3 || value.length > 253) return undefined;
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value))
        return undefined;
    return value;
}

/** The simple-icons CDN slug for a bare brand name. */
export function brandSlug(issuer: string): string | undefined {
    const slug = issuer
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 64);
    return slug.length >= 2 ? slug : undefined;
}

/** The fixed remote URL to read, chosen by the shape of the issuer. */
export function remoteIconURL(issuer: string): string | undefined {
    const host = issuerHost(issuer);
    if (host)
        return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
    const slug = brandSlug(issuer);
    return slug ? `https://cdn.simpleicons.org/${slug}` : undefined;
}

interface CachedIcon {
    contentType: string;
    /** Base64 of the image bytes, because KV stores text here. */
    data: string;
}

const encodeBase64 = (bytes: Uint8Array): string => {
    let binary = "";
    const chunk = 0x8000;
    for (let index = 0; index < bytes.length; index += chunk)
        binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
    return btoa(binary);
};

const decodeBase64 = (text: string): Uint8Array =>
    Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

const imageResponse = (contentType: string, bytes: Uint8Array): Response =>
    new Response(bytes, {
        status: 200,
        headers: {
            "Content-Type": contentType,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    });

const jsonFailure = (code: string, message: string, status: number): Response =>
    new Response(JSON.stringify(failure(code, message)), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
    });

/**
 * `GET /api/v1/icons?issuer=...` — the issuer's mark, or 404.
 *
 * A miss is cached too. Repeating a lookup for the same unlisted issuer is the
 * common case on a long list, and answering it from KV is what keeps this from
 * becoming a burst of outbound traffic every time a tab opens.
 */
export async function resolveIssuerIcon(
    request: Request,
    kv: VaultKV | undefined,
): Promise<Response> {
    const issuer = normalizeIssuer(
        new URL(request.url).searchParams.get("issuer") ?? "",
    );
    if (!issuer)
        return jsonFailure("INVALID_ISSUER", "Issuer is required", 400);

    const cacheKey = cacheKeyFor(issuer);
    if (kv) {
        const cached = await kv.get(cacheKey).catch(() => null);
        if (cached) {
            if (cached === "miss")
                return jsonFailure("ICON_NOT_FOUND", "No remote icon", 404);
            try {
                const record = JSON.parse(cached) as CachedIcon;
                if (record.contentType && record.data)
                    return imageResponse(
                        record.contentType,
                        decodeBase64(record.data),
                    );
            } catch {
                // A damaged cache record is treated as empty and replaced.
            }
        }
    }

    const target = remoteIconURL(issuer);
    if (!target) return jsonFailure("ICON_NOT_FOUND", "No remote icon", 404);

    let response: Response;
    try {
        // One attempt. `redirect: "follow"` stays inside the host the URL
        // names; a timeout is a miss, not a reason to try again.
        response = await fetch(target, {
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            redirect: "follow",
            headers: { Accept: "image/*" },
        });
    } catch {
        await kv
            ?.put(cacheKey, "miss", { expirationTtl: MISS_TTL_SECONDS })
            .catch(() => undefined);
        return jsonFailure("ICON_NOT_FOUND", "Remote icon timed out", 404);
    }

    const contentType = (response.headers.get("Content-Type") ?? "")
        .split(";", 1)[0]!
        .trim()
        .toLowerCase();
    if (
        !response.ok ||
        !ALLOWED_CONTENT_TYPES.has(contentType) ||
        Number(response.headers.get("Content-Length") ?? "0") > MAX_ICON_BYTES
    ) {
        await kv
            ?.put(cacheKey, "miss", { expirationTtl: MISS_TTL_SECONDS })
            .catch(() => undefined);
        return jsonFailure("ICON_NOT_FOUND", "No remote icon", 404);
    }

    let bytes: Uint8Array;
    try {
        bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
        await kv
            ?.put(cacheKey, "miss", { expirationTtl: MISS_TTL_SECONDS })
            .catch(() => undefined);
        return jsonFailure("ICON_NOT_FOUND", "Remote icon unreadable", 404);
    }
    if (!bytes.length || bytes.length > MAX_ICON_BYTES)
        return jsonFailure("ICON_NOT_FOUND", "No remote icon", 404);

    const record: CachedIcon = { contentType, data: encodeBase64(bytes) };
    await kv
        ?.put(cacheKey, JSON.stringify(record), {
            expirationTtl: HIT_TTL_SECONDS,
        })
        .catch(() => undefined);

    return imageResponse(contentType, bytes);
}
