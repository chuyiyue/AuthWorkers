import {
    DatabaseSyncIcon,
    Delete02Icon,
    Download04Icon,
    ShieldKeyIcon,
} from "@hugeicons/core-free-icons";

export type AppRoute = "/vault" | "/data-sources" | "/export" | "/settings";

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
        href: "/vault?panel=trash",
        labelKey: "aw_vault_trash",
        icon: Delete02Icon,
    },
];

const backTargets: Record<AppRoute, AppRoute | undefined> = {
    // Home has nowhere above it; the app bar shows the brand instead.
    "/vault": undefined,
    // Every other screen is one level under home now that the hub is gone.
    "/data-sources": "/vault",
    "/export": "/vault",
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
