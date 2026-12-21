/**
 * Uniform response envelopes and security headers for every `/api/*` response.
 * See DEVELOPMENT.md sections 11 and 15.
 */

export interface SuccessBody<T> {
    success: true;
    data: T;
}

export interface ErrorBody {
    success: false;
    error: {
        code: string;
        message: string;
    };
}

export const SERVICE_NAME = "auth-workers";
export const API_VERSION = "0.1.0";

/**
 * API responses must never be stored by a browser, intermediary or CDN.
 */
export const CACHE_CONTROL = "no-store";

/**
 * Deliberately restrained. A CSP is left to the zone-level config: the API's
 * users are `fetch` calls, so any policy that would actually change what this
 * Worker serves is the static frontend's. HSTS is not: it is one header, it is
 * inert over plain HTTP (browsers ignore it outside a secure context), and it
 * keeps the deployment from being reachable over http:// once a browser has seen
 * it.
 */
export const SECURITY_HEADERS: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": CACHE_CONTROL,
    "Strict-Transport-Security": "max-age=63072000",
};

/**
 * The same set for HTML that the asset binding serves.
 *
 * Only HTML gets the extra headers: `no-store` on every stylesheet would defeat
 * caching, and framing rules on a font are noise. HSTS and nosniff are safe on
 * any response, so the asset branch applies them everywhere and this list on top
 * of a document.
 */
export const HTML_SECURITY_HEADERS: Record<string, string> = {
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
};

export const success = <T>(data: T): SuccessBody<T> => ({
    success: true,
    data,
});

export const failure = (
    code: string,
    message: string,
): ErrorBody => ({
    success: false,
    error: { code, message },
});
