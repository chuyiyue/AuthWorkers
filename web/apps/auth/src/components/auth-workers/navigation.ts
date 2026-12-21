import {
    DatabaseIcon,
    FileDownloadIcon,
    Settings01Icon,
    ShieldKeyIcon,
} from "@hugeicons/core-free-icons";

/**
 * Where every screen in the signed-in app sits, and where its back control
 * goes.
 *
 * The app has one hierarchy: the code list is home, settings is one level under
 * it, and the three maintenance screens hang off settings. Keeping that as data
 * means a back button cannot disagree with the navigation bar, and the whole
 * tree can be asserted in a test instead of being re-read by eye from every
 * component.
 */
export type AppRoute =
    "/vault" | "/settings" | "/data-sources" | "/export" | "/about";

export interface Destination {
    /** Route the control navigates to. */
    href: AppRoute;
    /** i18n key for the visible label. */
    labelKey: string;
    icon: typeof ShieldKeyIcon;
}

/** Home. The code list for every source is what the app is for. */
export const homeRoute: AppRoute = "/vault";

/**
 * The navigation entries, in order: home first, then the three screens reached
 * from settings. The same list drives the desktop bar, the mobile bar and the
 * settings page itself, so an entry cannot be present in one and missing in the
 * other.
 */
export const navDestinations: readonly Destination[] = [
    { href: "/vault", labelKey: "aw_nav_codes", icon: ShieldKeyIcon },
    {
        href: "/data-sources",
        labelKey: "aw_datasource_title",
        icon: DatabaseIcon,
    },
    { href: "/export", labelKey: "aw_export_title", icon: FileDownloadIcon },
    { href: "/settings", labelKey: "settings", icon: Settings01Icon },
];

const backTargets: Record<AppRoute, AppRoute | undefined> = {
    // Home has nowhere above it; the control is not rendered there.
    "/vault": undefined,
    "/settings": "/vault",
    // The three settings children come back to settings, never to home.
    "/data-sources": "/settings",
    "/export": "/settings",
    "/about": "/settings",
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
 * The nav entry that should read as current. A route that is not itself an
 * entry (`/about`, or a step of the Ente binding flow) highlights the entry it
 * belongs to, so the bars never go blank while the user is inside a section.
 */
export const activeNavRoute = (path: string): AppRoute | undefined => {
    const route = normalize(path);
    if (route === "/") return "/vault";
    if (navDestinations.some((destination) => destination.href === route))
        return route;
    return parentOf(route);
};

/**
 * Where the Ente binding flow goes back to. The flow starts at data sources, so
 * every step of it returns there rather than to the settings hub or home.
 */
export const enteFlowBackTarget: AppRoute = "/data-sources";
