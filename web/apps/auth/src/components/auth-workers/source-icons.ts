import { t } from "i18next";

/**
 * The logos a data source can be drawn with.
 *
 * A data source used to have exactly one possible mark, so a deployment with two
 * bound Ente accounts showed the same Ente tile twice and nothing on the list
 * said which row was which. The choice now comes from the project's own four
 * logos plus Ente Auth's four, all shipped in this app:
 *
 * | id | file | what it is |
 * | --- | --- | --- |
 * | `onme-default` | `brand/icon-default.svg` | purple tile with the O |
 * | `onme-dark` | `brand/icon-dark.svg` | same, dark tile |
 * | `onme-light` | `brand/icon-light.svg` | same, white tile |
 * | `onme-og` | `brand/icon-og.svg` | tile with the shield |
 * | `ente-default` | `app-icons/ente-auth-default.png` | Ente Auth default |
 * | `ente-dark` | `app-icons/ente-auth-dark.png` | Ente Auth dark |
 * | `ente-light` | `app-icons/ente-auth-light.png` | Ente Auth light |
 * | `ente-og` | `app-icons/ente-auth-og.png` | Ente Auth og |
 *
 * The Ente Auth files are copied from the upstream repository's own launcher
 * icons (`mobile/apps/auth/android/.../mipmap-xxxhdpi/icon_*.png`), so the choice
 * is "the real logos", not a second icon set invented here. Nothing is requested
 * from a remote host.
 *
 * The ids are what gets stored: `UiSettings.sourceIcons[sourceId]` in the vault's
 * sealed settings record, so the choice follows the account to another browser.
 * An id this build does not know resolves to `undefined`, and the caller draws
 * the source's built-in mark instead — a settings record written by a newer
 * version cannot leave a blank tile behind.
 */
export interface SourceIconOption {
    id: string;
    /** Path under `public/`, used by the list, the filter and the picker. */
    src: string;
    /** Translation key for the name shown under the swatch. */
    labelKey: string;
}

export const sourceIconOptions: readonly SourceIconOption[] = [
    {
        id: "onme-default",
        src: "/images/brand/icon-default.svg",
        labelKey: "aw_source_icon_onme_default",
    },
    {
        id: "onme-dark",
        src: "/images/brand/icon-dark.svg",
        labelKey: "aw_source_icon_onme_dark",
    },
    {
        id: "onme-light",
        src: "/images/brand/icon-light.svg",
        labelKey: "aw_source_icon_onme_light",
    },
    {
        id: "onme-og",
        src: "/images/brand/icon-og.svg",
        labelKey: "aw_source_icon_onme_og",
    },
    {
        id: "ente-default",
        src: "/images/app-icons/ente-auth-default.png",
        labelKey: "aw_source_icon_ente_default",
    },
    {
        id: "ente-dark",
        src: "/images/app-icons/ente-auth-dark.png",
        labelKey: "aw_source_icon_ente_dark",
    },
    {
        id: "ente-light",
        src: "/images/app-icons/ente-auth-light.png",
        labelKey: "aw_source_icon_ente_light",
    },
    {
        id: "ente-og",
        src: "/images/app-icons/ente-auth-og.png",
        labelKey: "aw_source_icon_ente_og",
    },
];

/** The logo's file, or `undefined` when the stored id is not one of the eight. */
export const sourceIconSrc = (id: string | undefined): string | undefined =>
    sourceIconOptions.find((option) => option.id === id)?.src;

/** The name to show in the picker, falling back to the raw id. */
export const sourceIconLabel = (option: SourceIconOption): string =>
    t(option.labelKey);
