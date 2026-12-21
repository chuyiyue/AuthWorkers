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
        <path d="M408 39h60v22c11-18 28-28 50-28 23 0 40 11 50 31 13-21 32-31 56-31 40 0 62 30 62 80v145h-60V125c0-17-7-27-20-27-15 0-22 12-22 31v129h-60V125c0-17-7-27-20-27-15 0-36 12-36 31v129h-60Z" />
        <path
            fillRule="evenodd"
            d="M844 174H754c5 18 15 28 31 28 11 0 20-5 28-15l29 36c-16 27-35 41-62 41-48 0-76-47-76-116s30-115 73-115c42 0 67 45 67 111Zm-91-49h45c-3-21-10-31-22-31s-20 11-23 31Z"
        />
    </svg>
);
