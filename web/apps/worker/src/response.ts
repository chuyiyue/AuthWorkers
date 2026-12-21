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
 * Deliberately restrained. HSTS and a CSP are left to the zone-level config so
 * that the static frontend can own its own policy once it is served from here.
 */
export const SECURITY_HEADERS: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": CACHE_CONTROL,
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
