/**
 * Draw the project's four logos with a continuous-curvature (squircle) base.
 *
 * Roye's note was "项目 logo 用圆角啊，参考小米 logo 的圆角曲率". A rounded
 * rectangle is not that: its corner turns at a constant radius and then meets the
 * straight edge with a visible kink, which is why `rx` looks cheap next to a real
 * app icon. Xiaomi's icon and modern platform icons use a superellipse — the
 * curve runs continuously from the flat edge into the corner, so there is no
 * seam to see at any size.
 *
 * This script writes, for each of the four variants:
 *
 * 1. the base as an SVG path sampled from the superellipse
 *    `|x/a|^n + |y/a|^n = 1` (n = 4, the iOS/Xiaomi shape) — see `squirclePath`;
 * 2. the variant's mark, untouched from the existing artwork, re-centred on the
 *    192-unit canvas the four originals used;
 * 3. `public/images/brand/icon-<variant>.svg`;
 * 4. `icon-<variant>-{32,180,192,512}.png`, `favicon.ico` (16/32/48),
 *    `apple-touch-icon.png` (180) and the top-level `favicon.png`.
 *
 * Everything is rasterised with `sharp`, which is already a dependency of the
 * web workspace, so the build does not need a new tool.
 *
 *     node scripts/brand-squircle.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const brand = join(here, "..", "public", "images", "brand");
const publicDirectory = join(here, "..", "public");

/** The canvas the four original icons used, times the scale they were drawn at. */
const canvas = 512;
const unit = 192;
const scale = canvas / unit;

/** 4 is the iOS/Xiaomi exponent: corners start turning early and end smoothly. */
const exponent = 4;
/**
 * Sample the superellipse `|x/a|^n + |y/a|^n = 1` into one closed path.
 *
 * Sampling the curve itself gives a true continuous-curvature corner, unlike a
 * rounded rectangle whose constant-radius corner meets the straight edge at a
 * visible kink. 256 samples is far past what 32 px can show and still a small
 * file.
 */
function squirclePath(x, y, width, height, n = exponent, samples = 256) {
    const a = width / 2;
    const b = height / 2;
    const cx = x + a;
    const cy = y + b;
    const points = [];
    for (let i = 0; i < samples; i++) {
        const t = (i / samples) * Math.PI * 2;
        const cos = Math.cos(t);
        const sin = Math.sin(t);
        points.push([
            cx + a * Math.sign(cos) * Math.abs(cos) ** (2 / n),
            cy + b * Math.sign(sin) * Math.abs(sin) ** (2 / n),
        ]);
    }
    return `M${points.map(([px, py]) => `${px.toFixed(2)} ${py.toFixed(2)}`).join("L")}Z`;
}

/**
 * The same base for a canvas that is not the 192-unit one (16 px favicons, 1024
 * px previews): the corner radius is held at the same fraction of the side, so
 * the shape is identical at every size rather than merely similar.
 */
function squirclePathFor(canvasSize, n = exponent, samples = 256) {
    return squirclePath(0, 0, canvasSize, canvasSize, n, samples);
}

/**
 * The mark from an existing icon, kept verbatim. The originals drew the mark on a
 * 192-unit grid scaled by 512/192; this returns the same paths so the drawing and
 * its colours are unchanged by the new base.
 */
const marks = {
    default: {
        fill: "#9610D6",
        background: "",
        body: `
<path fill="#FFFFFF" fill-rule="evenodd" stroke="#1C1C1C" stroke-width="4.3" d="M154 96 A58 59 0 1 1 38 96 A58 59 0 1 1 154 96 Z M118 96 A22 25 0 1 1 74 96 A22 25 0 1 1 118 96 Z"/>
<path fill="#C36FFF" d="M28 45 Q40 44 51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Q25 83 26 68 Z"/>
<path fill="#AC39FF" d="M51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Z"/>
<path d="M36 54 L35.5 67" stroke="#CC84FF" stroke-width="8" stroke-linecap="round"/>
<path fill="none" stroke="#1C1C1C" stroke-width="4" stroke-linejoin="round" d="M28 45 Q40 44 51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Q25 83 26 68 Z"/>`,
    },
    dark: {
        background: `
<defs><linearGradient id="background" x2="0%" y2="100%"><stop stop-color="#444444"/><stop offset="1" stop-color="#252525"/></linearGradient></defs>`,
        fill: "url(#background)",
        body: `
<path fill="#FFFFFF" fill-rule="evenodd" stroke="#1C1C1C" stroke-width="4.3" d="M154 96 A58 59 0 1 1 38 96 A58 59 0 1 1 154 96 Z M118 96 A22 25 0 1 1 74 96 A22 25 0 1 1 118 96 Z"/>
<path fill="#C36FFF" d="M28 45 Q40 44 51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Q25 83 26 68 Z"/>
<path fill="#AC39FF" d="M51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Z"/>
<path d="M36 54 L35.5 67" stroke="#CC84FF" stroke-width="8" stroke-linecap="round"/>
<path fill="none" stroke="#1C1C1C" stroke-width="4" stroke-linejoin="round" d="M28 45 Q40 44 51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Q25 83 26 68 Z"/>`,
    },
    light: {
        fill: "#FFFFFF",
        background: "",
        body: `
<path fill="#FFFFFF" fill-rule="evenodd" stroke="#1C1C1C" stroke-width="4.3" d="M154 96 A58 59 0 1 1 38 96 A58 59 0 1 1 154 96 Z M118 96 A22 25 0 1 1 74 96 A22 25 0 1 1 118 96 Z"/>
<path fill="#C36FFF" d="M28 45 Q40 44 51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Q25 83 26 68 Z"/>
<path fill="#AC39FF" d="M51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Z"/>
<path d="M36 54 L35.5 67" stroke="#CC84FF" stroke-width="8" stroke-linecap="round"/>
<path fill="none" stroke="#1C1C1C" stroke-width="4" stroke-linejoin="round" d="M28 45 Q40 44 51 39 Q61 45 73 47 L71 70 Q70 84 47 93 Q25 83 26 68 Z"/>`,
    },
    og: {
        fill: "#9610D6",
        background: "",
        body: `
<path fill="#D39BFF" d="M96 37 Q123 51 145 51 Q148 51 148 55 V100 C148 132 127 145 96 160 C65 145 44 132 44 100 V55 Q44 51 48 51 Q70 51 96 37 Z"/>
<path fill="#B54AFF" d="M96 37 Q123 51 145 51 Q148 51 148 55 V100 C148 132 127 145 96 160 Z"/>
<path fill="none" stroke="#1C1C1C" stroke-width="4.5" stroke-linejoin="round" d="M96 37 Q123 51 145 51 Q148 51 148 55 V100 C148 132 127 145 96 160 C65 145 44 132 44 100 V55 Q44 51 48 51 Q70 51 96 37 Z"/>
<path fill="#FFFFFF" fill-rule="evenodd" stroke="#1C1C1C" stroke-width="3.5" d="M126 94 A30 31 0 1 1 66 94 A30 31 0 1 1 126 94 Z M108 94 A12 13 0 1 1 84 94 A12 13 0 1 1 108 94 Z"/>`,
    },
};

/** The full SVG for one variant: squircle base, then the mark on its grid. */
function variantSVG(name) {
    const mark = marks[name];
    const fill = mark.fill ?? "#000000";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">
<g transform="scale(${scale})">
${mark.background}<path fill="${fill}" d="${squirclePath(0, 0, unit, unit)}"/>
<clipPath id="base"><path d="${squirclePath(0, 0, unit, unit)}"/></clipPath>
<g clip-path="url(#base)">${mark.body}
</g>
</g>
</svg>
`;
}

/**
 * The same drawing at one raster size. `fit: "contain"` keeps the square exact,
 * and `density` is raised so the 32 px render is resampled from a large canvas
 * rather than rasterised small — that is what keeps the O legible at favicon size.
 */
const render = async (svg, size) =>
    sharp(Buffer.from(svg), { density: 1536 })
        .resize(size, size, { fit: "fill" })
        .png({ compressionLevel: 9 })
        .toBuffer();

/** A minimal multi-size .ico: PNG payloads, which every browser reads. */
function ico(images) {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(0, 0);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(images.length, 4);
    let offset = 6 + images.length * 16;
    const directory = [];
    for (const { size, data } of images) {
        const entry = Buffer.alloc(16);
        entry.writeUInt8(size >= 256 ? 0 : size, 0);
        entry.writeUInt8(size >= 256 ? 0 : size, 1);
        entry.writeUInt8(0, 2);
        entry.writeUInt8(0, 3);
        entry.writeUInt16LE(1, 4);
        entry.writeUInt16LE(32, 6);
        entry.writeUInt32LE(data.length, 8);
        entry.writeUInt32LE(offset, 12);
        offset += data.length;
        directory.push(entry);
    }
    return Buffer.concat([header, ...directory, ...images.map((i) => i.data)]);
}

const outputs = async () => {
    mkdirSync(brand, { recursive: true });
    for (const name of Object.keys(marks)) {
        const svg = variantSVG(name);
        writeFileSync(join(brand, `icon-${name}.svg`), svg);
        for (const size of [32, 180, 192, 512]) {
            writeFileSync(
                join(brand, `icon-${name}-${size}.png`),
                await render(svg, size),
            );
        }
        console.log(`icon-${name}: svg + 32/180/192/512 png`);
    }

    // The default variant is the one the browser chrome and the home screen use.
    const defaultSVG = variantSVG("default");
    writeFileSync(join(publicDirectory, "favicon.png"), await render(defaultSVG, 32));
    writeFileSync(join(publicDirectory, "apple-touch-icon.png"), await render(defaultSVG, 180));
    writeFileSync(
        join(publicDirectory, "favicon.ico"),
        ico(
            await Promise.all(
                [16, 32, 48].map(async (size) => ({
                    size,
                    data: await render(defaultSVG, size),
                })),
            ),
        ),
    );
    console.log("favicon.png, apple-touch-icon.png, favicon.ico (16/32/48)");
};

await outputs();
