/**
 * Passkey second factor on a deployment Ente Accounts will not call back to.
 *
 * Upstream's default hand-off sends the browser to Ente Accounts with a
 * `redirect` back to this origin's `/passkeys/finish`. Accounts only allows
 * that callback for its own hosts (`web/apps/accounts/src/services/passkey.ts`,
 * `_isWhitelistedRedirect`), so for `auth.oonn.me` the round trip ends on
 * "invalid URL" and the sign-in is a dead end.
 *
 * The same page has a second, officially shipped branch: with
 * `pollOnly=true` it performs the WebAuthn assertion on the Ente origin and
 * leaves the result in the login session, which the requesting app reads back
 * with `GET /users/two-factor/passkeys/get-token`. The web extension already
 * signs in exactly this way (`web/packages/accounts/services/passkey.ts`,
 * `pollOnly` in the params). This module drives that branch and reads the
 * result back through the prelogin WASM client, so no token ever travels in a
 * URL and this origin never needs to be an Ente callback host.
 *
 * Verified against upstream d4ebed04: Accounts verify page sets
 * the session to "verified" when no redirect is present
 * (`web/apps/accounts/src/pages/passkeys/verify.tsx`), and the server stores the
 * sealed response for that branch (`server/pkg/api/user.go`,
 * `FinishPasskeyAuthenticationCeremony`, `publishForPolling`).
 *
 * `enteCrossOriginPasskey` records this source path; the chain is exercised
 * with synthetic fixtures only, so a real passkey sign-in is still pending
 * acceptance.
 */

/** What the hand-off screen shows. */
export type PasskeyHandoffStatus =
    /** Waiting for the user to finish on the Ente Accounts tab. */
    | "waiting"
    /** A poll is in flight. */
    | "checking"
    /** A poll ran and Accounts has not verified the session yet. */
    | "pending"
    /** Accounts verified the session, but the browser refused to store it. */
    | "finishing";

export interface PasskeyHandoffParams {
    accountsURL: string;
    passkeySessionID: string;
}

const verifyPath = "/passkeys/verify";

/**
 * The client package Accounts expects on the polling branch. It accepts
 * `pollOnly` only for the Ente Auth web client, which this app builds as
 * (`web/packages/base/app.ts`, `clientPackageName`).
 */
export const passkeyPollingClientPackage = "io.ente.auth.web";

const accountsBase = (accountsURL: string): URL => {
    const url = new URL(accountsURL);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("Accounts URL must be http or https");
    }
    return url;
};

/**
 * URL of the Accounts page that runs the WebAuthn assertion for this session.
 *
 * No `redirect` and no `recover` on purpose: a redirect makes Accounts apply
 * its callback allow-list, which rejects this deployment, and the polling
 * branch refuses any request that carries one.
 */
export const passkeyPollingVerifyURL = ({
    accountsURL,
    passkeySessionID,
}: PasskeyHandoffParams): string => {
    const url = accountsBase(accountsURL);
    url.pathname = `${url.pathname.replace(/\/$/, "")}${verifyPath}`;
    url.search = new URLSearchParams({
        clientPackage: passkeyPollingClientPackage,
        passkeySessionID,
        pollOnly: "true",
    }).toString();
    url.hash = "";
    return url.href;
};

/**
 * Where Accounts redirects after verification when it is given a callback at
 * all. Kept for the diagnostics on the stalled screen: an `unknownRedirect`
 * banner there is the proof that the callback was refused.
 */
export const passkeyCallbackURL = (origin: string): string =>
    new URL("/passkeys/finish", origin).href;

/**
 * Reads the sealed result of a verified passkey session.
 *
 * `check` is `checkPasskeyVerificationStatus` from `ente-prelogin-wasm`; it is
 * passed in so the state machine stays testable without a browser or a network.
 */
export interface PasskeyPollResult<T> {
    status: "verified" | "pending" | "expired" | "failed";
    response?: T;
}

/** Errors the Accounts client reports for a session that is gone. */
const isExpiredError = (error: unknown): boolean => {
    const name = (error as { name?: unknown } | undefined)?.name;
    return (
        name === "session_expired" || name === "second_factor_session_expired"
    );
};

export const pollPasskeyVerification = async <T>(
    passkeySessionID: string,
    check: (sessionID: string) => Promise<T | undefined>,
): Promise<PasskeyPollResult<T>> => {
    try {
        const response = await check(passkeySessionID);
        return response === undefined
            ? { status: "pending" }
            : { status: "verified", response };
    } catch (error) {
        return { status: isExpiredError(error) ? "expired" : "failed" };
    }
};
