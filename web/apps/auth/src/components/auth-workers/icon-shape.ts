/**
 * Tile shapes for square icon slots.
 *
 * The brand logos are square tiles with their own curved background, so they are
 * shown as-is. Issuer artwork from the vendored catalogue is not: those files
 * are about logos on a page, not icons in a circle, and many declare almost no
 * background at all. Rendering them as their own white card inside a circle is
 * how one blank-looking tile ends up on the list while its neighbours look
 * filled, so every tile here carries the same backing and the artwork is shaved
 * to a single measured size.
 */
import type { CSSProperties } from "react";

/** Backing under issuer artwork, in both themes. */
export const tileBacking = "#ffffff";
export const tileBackingDark = "#f4f2f8";

/** Artwork size as a fraction of the tile, measured over the catalogued art. */
export const issuerArtScale = 0.72;

/** Width of the neutral ring a tile carries when its artwork is nearly square. */
export const tileRing = "inset 0 0 0 1px rgba(28, 28, 28, 0.10)";

/** CSS `object-fit` for a file that fills its own square (`fill` entries). */
export const tileFillFit: CSSProperties["objectFit"] = "cover";

/**
 * The artwork of a vendored brand file as a fraction of its canvas.
 *
 * Brand files are exported tight to their own bounding box, so this is 1 unless
 * the file declares an extreme aspect ratio, in which case scaling by the long
 * edge would push the short edge out of the tile.
 */
export const artScaleFor = (aspect?: number): number =>
    aspect === undefined || aspect >= 0.5 ? issuerArtScale : 1;
