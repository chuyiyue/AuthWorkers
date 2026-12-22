import { normalizeProviderTitle } from "./issuer-icons";

/**
 * Remote issuer marks, asked for only when the bundled catalogue has no match.
 *
 * The request goes to this deployment (`/api/v1/icons`), never to a third party:
 * the Worker asks the remote service with the issuer's name or domain and
 * nothing else. The browser sends no account, no code and no vault field.
 *
 * The cache is this page's memory. Nothing is written to storage, so a reload or
 * another device starts clean; that is the brief's "do not put business state on
 * the device". One entry per issuer — including a miss — means the same issuer
 * is queried once per page even when it appears on many rows.
 *
 * A failure, a timeout or a response that is not an image resolves to
 * `undefined`, and the caller keeps drawing the letter avatar. There is no
 * retry: a list should not hammer anything.
 */

const TIMEOUT_MS = 3000;

const lookups = new Map<string, Promise<string | undefined>>();

/** The same-origin lookup URL. The issuer is the only value in it. */
export const remoteIssuerIconURL = (issuer: string): string =>
    `/api/v1/icons?issuer=${encodeURIComponent(issuer.trim())}`;

/**
 * The issuer's remote mark as an object URL, or `undefined`.
 *
 * The first call for an issuer starts one request; later calls share that same
 * promise, so a screen with repeated issuers never sends more than one lookup.
 */
export const loadRemoteIssuerIcon = (
    issuer: string,
): Promise<string | undefined> => {
    const key = normalizeProviderTitle(issuer);
    if (!key) return Promise.resolve(undefined);

    const cached = lookups.get(key);
    if (cached) return cached;

    const lookup = fetch(remoteIssuerIconURL(issuer), {
        credentials: "same-origin",
        signal: AbortSignal.timeout(TIMEOUT_MS),
    })
        .then(async (response) => {
            const type = (response.headers.get("Content-Type") ?? "")
                .split(";", 1)[0]!
                .trim()
                .toLowerCase();
            if (!response.ok || !type.startsWith("image/")) return undefined;
            const blob = await response.blob();
            if (!blob.size) return undefined;
            return URL.createObjectURL(blob);
        })
        .catch(() => undefined);

    lookups.set(key, lookup);
    return lookup;
};

/** Test seam: forget this page's lookups. Never called by the app. */
export const resetRemoteIssuerIcons = () => lookups.clear();
