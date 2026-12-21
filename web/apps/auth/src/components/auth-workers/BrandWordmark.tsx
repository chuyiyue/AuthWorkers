import type React from "react";

// Match the upstream wordmark's canvas, x-height, and heavy rounded strokes.
export const BrandWordmark = (): React.JSX.Element => (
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
