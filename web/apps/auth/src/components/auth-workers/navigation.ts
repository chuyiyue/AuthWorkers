import {
    CloudIcon,
    DatabaseSyncIcon,
    Delete02Icon,
    Download04Icon,
    PlugIcon,
    ShieldKeyIcon,
} from "@hugeicons/core-free-icons";

export type AppRoute =
    | "/vault"
    | "/data-sources"
    | "/export"
    | "/cloud-sync"
    | "/mcp-settings"
    | "/settings";

export const homeRoute: AppRoute = "/vault";

interface Destination {
    href: string;
    labelKey: string;
    icon: typeof ShieldKeyIcon;
}

export const settingsDestinations: readonly Destination[] = [
    {
        href: "/data-sources",
        labelKey: "aw_datasource_title",
        icon: DatabaseSyncIcon,
    },
    { href: "/export", labelKey: "aw_export_title", icon: Download04Icon },
    {
        href: "/cloud-sync",
        labelKey: "aw_cloud_sync_title",
        icon: CloudIcon,
    },
    {
        href: "/vault?panel=trash",
        labelKey: "aw_vault_trash",
        icon: Delete02Icon,
    },
    // MCP sits beside data sources: it is the other way this account's codes
    // leave the browser, and it is governed by its own credentials.
    { href: "/mcp-settings", labelKey: "aw_mcp_title", icon: PlugIcon },
];

const backTargets: Record<AppRoute, AppRoute | undefined> = {
    // Home has nowhere above it; the app bar shows the brand instead.
    "/vault": undefined,
    "/data-sources": "/vault",
    "/export": "/vault",
    // Cloud sync is one level down from settings, beside export and backup.
    "/cloud-sync": "/settings",
    // `/mcp` itself is the protocol endpoint, not a screen; the settings screen
    // sits one level under settings like cloud sync.
    "/mcp-settings": "/settings",
    "/settings": "/vault",
};

/**
 * `/` is not a screen of its own: it replaces itself with `/vault` before
 * anything renders, so it belongs to the home entry. Every other path is looked
 * up as itself.
 */
const normalize = (path: string): AppRoute | "/" => {
    const route = path.replace(/\/+$/, "") || "/";
    return route === "/" ? "/" : (route as AppRoute);
};

const parentOf = (path: string): AppRoute | undefined => {
    const route = normalize(path);
    if (route === "/") return "/vault";
    return backTargets[route];
};

/** The screen a back control on `path` returns to, or `undefined` at home. */
export const backTargetFor = (path: string): AppRoute | undefined =>
    parentOf(path);

/**
 * Where the Ente binding flow goes back to. The flow starts at data sources, so
 * every step of it returns there.
 */
export const enteFlowBackTarget: AppRoute = "/data-sources";
