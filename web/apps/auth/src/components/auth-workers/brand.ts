/**
 * Branding facts for this deployment. onme is an independent,
 * self-hosted client for Ente Auth data; it is not operated by Ente.
 *
 * The version string is a build placeholder kept in one place so the release
 * step can bump it without touching components.
 */
export const appBrandName = "onme";

export const appVersion = "0.1.0-dev";

/** Source repository, linked from the About screen. */
export const sourceRepoURL = "https://github.com/chuyiyue/AuthWorkers";

/** Upstream project this client is derived from. */
export const upstreamProjectURL = "https://github.com/ente-io/ente";

export const upstreamProductURL = "https://ente.com/auth/";

/** AGPL-3.0 upstream license text lives in the repository root. */
export const licenseURL = `${sourceRepoURL}/blob/main/LICENSE`;

/** Upstream copyright notice, kept verbatim next to our attribution. */
export const upstreamCopyrightNotice =
    "Copyright (c) 2022 Ente Technologies Private Limited";
