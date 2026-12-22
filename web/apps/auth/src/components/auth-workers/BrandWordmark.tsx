import type React from "react";

/**
 * Where the wordmark is drawn.
 *
 * `ShopLogo` is the product mark: the drawn `onme` word. `Auth` is the drawn
 * `auth` word, which Roye asked for on the toolbar (2026-12-22 17:22) and again
 * at the top left of the sign-in screen (2026-12-22 21:51), while the product
 * name stays `onme` in the browser title, the manifest, the settings and about
 * screens, the welcome copy, the share page and the sign-in form itself.
 */
export const WordmarkVariant = {
    ShopLogo: "shopLogo",
    Auth: "auth",
} as const;

export type WordmarkVariant =
    (typeof WordmarkVariant)[keyof typeof WordmarkVariant];

interface BrandWordmarkProps {
    variant?: WordmarkVariant;
}

/**
 * The drawn wordmark, in the heavy rounded strokes of the upstream word.
 *
 * Both variants are drawn rather than set in a system font: the letterforms
 * are the brand, and a text fallback would read as a different product. The
 * `auth` word is built from the same stroke weight and round terminals as
 * `onme`; it is a path set, not a font, so it scales with the toolbar and the
 * sign-in panel and keeps its look on the phone.
 */
export const BrandWordmark = ({
    variant = WordmarkVariant.ShopLogo,
}: BrandWordmarkProps = {}): React.JSX.Element =>
    variant === WordmarkVariant.Auth ? <AuthWordmark /> : <OnmeWordmark />;

/** The product wordmark: `onme`. */
const OnmeWordmark = (): React.JSX.Element => (
    <svg
        role="img"
        aria-label="onme"
        height={18}
        viewBox="0 0 844 264"
        xmlns="http://www.w3.org/2000/svg"
        fill="currentColor"
    >
        <path
            fillRule="evenodd"
            d="M92 33C38 33 0 81 0 148s38 116 92 116 92-49 92-116S146 33 92 33Zm0 66c19 0 31 19 31 49s-12 50-31 50-31-20-31-50 12-49 31-49Z"
        />
        <path d="M207 39h60v22c12-18 29-28 52-28 43 0 65 34 65 85v140h-61V131c0-22-9-33-26-33-19 0-30 14-30 37v123h-60Z" />
        <path d="M408 39h51v22c10-18 25-28 44-28 20 0 34 10 43 29 11-19 27-29 47-29 35 0 54 29 54 77v148h-51V125c0-18-6-27-17-27-13 0-21 12-21 31v129h-51V125c0-18-8-27-22-27-15 0-26 12-26 31v129h-51Z" />
        <path
            fillRule="evenodd"
            d="M844 174H726c6 18 19 28 39 28 14 0 27-5 38-15l33 36c-20 27-45 41-76 41-58 0-93-47-93-116S704 33 756 33c55 0 88 45 88 111Zm-119-49h60c-4-21-14-31-30-31-15 0-26 11-30 31Z"
        />
    </svg>
);

/**
 * The `auth` wordmark: the toolbar's and the sign-in panel's word.
 *
 * Four letters on the same baseline and height as the product word, drawn
 * with the same stroke weight (about 60 units of 264): the `a` is the
 * product word's bowl with a straight stem on its right, the `u` is that
 * bowl opened at the top, the `t` is a stem with its cross bar, and the
 * `h` repeats the `n` shape from `onme`. Each letter is its own path
 * inside the viewBox, so the word stays legible at toolbar and sign-in size.
 */
const AuthWordmark = (): React.JSX.Element => (
    <svg
        role="img"
        aria-label="auth"
        height={18}
        viewBox="0 0 744 264"
        xmlns="http://www.w3.org/2000/svg"
        fill="currentColor"
    >
        {/* a — bowl plus stem on the right */}
        <path
            fillRule="evenodd"
            d="M92 33C38 33 0 81 0 148s38 116 92 116 92-49 92-116S146 33 92 33Zm0 66c19 0 31 19 31 49s-12 50-31 50-31-20-31-50 12-49 31-49Z"
        />
        <path d="M152 39h60v219h-60Z" />
        {/* u — two stems joined by the bowl */}
        <path d="M236 39h60v146c0 18 8 27 24 27s24-9 24-27V39h60v146c0 48-33 79-84 79s-84-31-84-79Z" />
        {/* t — stem with its cross bar */}
        <path d="M440 10h56v70h44v52h-44v126h-56V132h-28V80h28Z" />
        {/* h — stem plus the n shoulder from the product word */}
        <path d="M564 33h60v77c12-15 29-24 52-24 43 0 65 34 65 85v87h-61v-92c0-22-9-33-26-33-19 0-30 14-30 37v88h-60Z" />
    </svg>
);
