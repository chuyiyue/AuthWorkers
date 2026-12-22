import type React from "react";

/**
 * Where the wordmark is drawn.
 *
 * `ShopLogo` is the product mark: the drawn `onme` word. `AppBar` is the
 * toolbar's word, which Roye asked to read `auth` (2026-12-22 17:22) while the
 * product name stays `onme` in the browser title, the manifest, the settings
 * and about screens, the welcome copy and the share page.
 */
export const WordmarkVariant = {
    ShopLogo: "shopLogo",
    AppBar: "appBar",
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
 * `onme`; it is a path set, not a font, so it scales with the toolbar and keeps
 * its look on the phone.
 */
export const BrandWordmark = ({
    variant = WordmarkVariant.ShopLogo,
}: BrandWordmarkProps = {}): React.JSX.Element =>
    variant === WordmarkVariant.AppBar ? <AuthWordmark /> : <OnmeWordmark />;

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
 * The toolbar wordmark: `auth`.
 *
 * Four letters on the same baseline and cap height as the product word, drawn
 * with the same stroke weight (the `onme` strokes are about 62 units of 264) and
 * the same round terminals: the `a` keeps its single-storey bowl and its
 * straight stem, the `u` and the `t` are drawn as one and a half widths of bowl
 * plus stem, and the `h` repeats the `n` shape from `onme` with a taller stem.
 * Ascenders (`t`, `h`) run from y=33 to the baseline at y=238, the x-height
 * letters from y=112, exactly as in the product word.
 */
const AuthWordmark = (): React.JSX.Element => (
    <svg
        role="img"
        aria-label="auth"
        height={18}
        viewBox="0 0 556 264"
        xmlns="http://www.w3.org/2000/svg"
        fill="currentColor"
    >
        {/* a — single-storey bowl, stem on the right */}
        <path
            fillRule="evenodd"
            d="M104 100c-52 0-88 44-88 69s36 69 88 69c26 0 46-10 58-26v20h62V106h-62v20c-12-16-32-26-58-26Zm10 47c20 0 34 18 34 22s-14 22-34 22-32-18-32-22 12-22 32-22Z"
        />
        {/* u — bowl plus stem, the stem runs past the bowl's bottom */}
        <path d="M196 112h58v87c0 20 10 31 27 31s30-14 30-35v-83h58v152h-58v-20c-12 16-29 25-51 25-40 0-64-32-64-79Z" />
        {/* t — ascender with its cross bar */}
        <path d="M376 33h62v79h46v52h-46v100h-62Z" />
        {/* h — stem plus the n shoulder from the product word */}
        <path d="M494 33h62v91c12-15 29-24 51-24 40 0 61 33 61 82v82h-62V166c0-20-8-30-23-30-17 0-27 13-27 34v94h-62Z" />
    </svg>
);
