import {
    DatabaseIcon,
    FileDownloadIcon,
    InformationCircleIcon,
    ShieldKeyIcon,
} from "@hugeicons/core-free-icons";

/**
 * Where every screen in the signed-in app sits, and where its back control
 * goes.
 *
 * Round two flattens the tree Roye called out: there is no settings hub between
 * the code list and the three maintenance screens any more. Data sources,
 * export and about are one click from the header menu on every screen, and the
 * menu itself is the only place they are listed — a settings page that repeats
 * the same entries (and a second sign-out) is the nesting she was complaining
 * about.
 *
 * So the hierarchy is two levels: home, and everything that comes back to home.
 */
export type AppRoute =
    | "/vault"
    | "/data-sources"
    | "/export"
    | "/about"
    | "/settings";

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
 * The destinations the header menu offers, in order. Sign-out is not here: it
 * is the menu's last, separated entry, and it is the only one.
 *
 * `/settings` is deliberately absent. It still answers on the URL it always had
 * — it holds the few real preferences, not a second copy of this list — but it
 * is not a stop on the way to anything, so it is not a destination.
 */
export const navDestinations: readonly Destination[] = [
    { href: "/vault", labelKey: "aw_nav_codes", icon: ShieldKeyIcon },
    {
        href: "/data-sources",
        labelKey: "aw_datasource_title",
        icon: DatabaseIcon,
    },
    { href: "/export", labelKey: "aw_export_title", icon: FileDownloadIcon },
    { href: "/about", labelKey: "aw_about_title", icon: InformationCircleIcon },
];

const backTargets: Record<AppRoute, AppRoute | undefined> = {
    // Home has nowhere above it; the control is not rendered there.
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
 * The nav entry that should read as current. A route that is not itself an
 * entry (`/about` is one; a step of the Ente binding flow is not) highlights
 * the entry it belongs to, so the bars never go blank mid-section.
 */
export const activeNavRoute = (path: string): AppRoute | undefined => {
    const route = normalize(path);
    if (route === "/") return "/vault";
    if (navDestinations.some((destination) => destination.href === route))
        return route;
    return "/vault";
};

/**
 * Where the Ente binding flow goes back to. The flow starts at data sources, so
 * every step of it returns there.
 */
export const enteFlowBackTarget: AppRoute = "/data-sources";
