import {
    DatabaseSyncIcon,
    Delete02Icon,
    Download04Icon,
    FileDownloadIcon,
    InformationCircleIcon,
    ShieldKeyIcon,
} from "@hugeicons/core-free-icons";

/**
 * Where every screen in the signed-in app sits, and where its back control
 * goes.
 *
 * The tree is two levels: home, and everything that comes back to home. The
 * settings screen is a flat list of those screens; nothing is nested inside
 * anything else, and no screen is listed twice.
 *
 * Roye 2026-12-22 17:24 merged two entries into one: the sync history is a
 * section of the data sources screen, so syncing is not a destination of its
 * own any more. A link that still points at the old sync panel is answered by
 * the vault screen, which forwards it to the history section.
 */
export type AppRoute =
    | "/vault"
    | "/data-sources"
    | "/export"
    | "/about"
    | "/settings";

export interface Destination {
    /** Route the row navigates to. */
    href: string;
    /** i18n key for the visible title. */
    labelKey: string;
    /** i18n key for the one line under the title. */
    bodyKey: string;
    icon: typeof ShieldKeyIcon;
    /** Shown in the guide row rather than the main list. */
    secondary?: boolean;
}

/** Home. The code list for every source is what the app is for. */
export const homeRoute: AppRoute = "/vault";

/**
 * The settings list, in the order a reader needs it: the codes, what was
 * deleted, where the codes come from (with the sync history under it), how to
 * take them out, and what this is.
 *
 * It is data, not markup, so the test can assert that no function is listed
 * twice and no page can grow a second entry point beside it.
 */
export const settingsDestinations: readonly Destination[] = [
    {
        href: "/vault",
        labelKey: "aw_vault_codes_tab",
        bodyKey: "aw_settings_vault_body",
        icon: ShieldKeyIcon,
    },
    {
        href: "/vault?panel=trash",
        labelKey: "aw_vault_trash",
        bodyKey: "aw_settings_trash_body",
        icon: Delete02Icon,
    },
    {
        href: "/data-sources",
        labelKey: "aw_datasource_title",
        bodyKey: "aw_settings_datasources_body",
        icon: DatabaseSyncIcon,
    },
    {
        href: "/export",
        labelKey: "aw_export_title",
        bodyKey: "aw_settings_export_body",
        icon: Download04Icon,
    },
    {
        href: "/about",
        labelKey: "aw_about_title",
        bodyKey: "aw_settings_about_body",
        icon: InformationCircleIcon,
    },
    {
        href: "/welcome?guide=1",
        labelKey: "aw_onboarding_title",
        bodyKey: "aw_settings_guide_body",
        icon: FileDownloadIcon,
        secondary: true,
    },
];

const backTargets: Record<AppRoute, AppRoute | undefined> = {
    // Home has nowhere above it; the app bar shows the brand instead.
    "/vault": undefined,
    // Every other screen is one level under home now that the hub is gone.
    "/data-sources": "/vault",
    "/export": "/vault",
    "/about": "/vault",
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
