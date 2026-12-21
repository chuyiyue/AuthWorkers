/**
 * Write `public/images/brand/preview.png`: the four logos side by side, with the
 * shape shown against a rounded rectangle to make the difference visible, and
 * every raster size the app actually serves.
 *
 *     node scripts/brand-preview.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const publicDirectory = join(here, "..", "public");
const brand = join(publicDirectory, "images", "brand");

const dataURL = (path, type) =>
    `data:${type};base64,${readFileSync(path).toString("base64")}`;

const variants = ["default", "dark", "light", "og"];
const label = { default: "default", dark: "dark", light: "light", og: "og" };

const tile = (name) => `
    <figure class="tile">
        <img src="${dataURL(join(brand, `icon-${name}.svg`), "image/svg+xml")}" />
        <figcaption>${label[name]}</figcaption>
    </figure>`;

const sizes = (name) =>
    [512, 192, 180, 32, 16]
        .map((size) => {
            const file =
                size === 16
                    ? join(publicDirectory, "favicon.png")
                    : join(brand, `icon-${name}-${size}.png`);
            return `<img src="${dataURL(file, "image/png")}" width="${size}" height="${size}" />`;
        })
        .join("");

const html = `<!doctype html>
<html>
<body>
<style>
    * { box-sizing: border-box; }
    body {
        margin: 0;
        padding: 28px;
        background: #f4f1fa;
        color: #1c1c1c;
        font: 13px/1.4 ui-sans-serif, system-ui, sans-serif;
        width: 980px;
    }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p.lead { margin: 0 0 20px; color: #5b5566; max-width: 760px; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #6b6478; margin: 22px 0 8px; }
    .row { display: flex; gap: 22px; align-items: flex-end; }
    .tile { margin: 0; text-align: center; background: #fff; border-radius: 12px; padding: 12px; }
    .tile img { width: 108px; height: 108px; display: block; margin: 0 auto 6px; }
    figcaption { color: #6b6478; font-size: 11px; }
    .sizes { display: flex; gap: 14px; align-items: flex-end; background: #fff; border-radius: 12px; padding: 12px; }
    .sizes img { display: block; }
    .served { display: flex; gap: 22px; align-items: flex-end; background: #fff; border-radius: 12px; padding: 12px 14px; }
    .served figure { margin: 0; text-align: center; }
    .served figcaption { font-size: 10px; color: #6b6478; margin-top: 4px; }
    .compare { display: flex; gap: 22px; align-items: center; background: #fff; border-radius: 12px; padding: 14px; }
    .compare figure { margin: 0; text-align: center; }
    .compare .blob { width: 108px; height: 108px; background: #9610d6; }
    .rx { border-radius: 21.6%; }
    .squircle { clip-path: path("PLACEHOLDER"); background: #9610d6; }
    .note { color: #6b6478; font-size: 11px; margin-left: 8px; }
</style>
<h1>onme logo — continuous-curvature (squircle) base</h1>
<p class="lead">
    The base is the superellipse <code>|x/a|<sup>4</sup> + |y/a|<sup>4</sup> = 1</code> sampled into one closed
    path, so the corner has no constant radius and no seam where it meets the edge. The O, the shield and every
    colour are the previous artwork, unchanged.
</p>

<h2>Shape comparison, same square, same 21.6% corner</h2>
<div class="compare">
    <figure>
        <div class="blob rx"></div>
        <figcaption>rounded rectangle (rx)</figcaption>
    </figure>
    <figure>
        <div class="blob squircle"></div>
        <figcaption>squircle (n = 4)</figcaption>
    </figure>
    <span class="note">The rx corner turns at a constant radius and then meets the edge; the squircle turns
    earlier, flatter, and leaves the edge continuously.</span>
</div>

<h2>Four variants</h2>
<div class="row">${variants.map(tile).join("")}</div>

<h2>Every raster size the app ships</h2>
<div class="sizes" style="margin-bottom:10px">
    <span style="font-size:11px;color:#6b6478">512 · 192 · 180 · 32 · 16</span>
</div>
<div class="sizes" style="margin-bottom:10px">
    ${variants.map((name) => `<span class="sizes">${sizes(name)}</span>`).join("")}
</div>

<h2>Served by the app</h2>
<div class="served">
    <figure>
        <img src="${dataURL(join(publicDirectory, "favicon.png"), "image/png")}" width="32" height="32" />
        <figcaption>favicon.png 32</figcaption>
    </figure>
    <figure>
        <img src="${dataURL(join(publicDirectory, "favicon.png"), "image/png")}" width="16" height="16" />
        <figcaption>16</figcaption>
    </figure>
    <figure>
        <img src="${dataURL(join(publicDirectory, "apple-touch-icon.png"), "image/png")}" width="60" height="60" />
        <figcaption>apple-touch 180</figcaption>
    </figure>
    <figure>
        <img src="${dataURL(join(brand, "icon-default-192.png"), "image/png")}" width="60" height="60" />
        <figcaption>PWA 192</figcaption>
    </figure>
    <figure>
        <img src="${dataURL(join(brand, "icon-default-512.png"), "image/png")}" width="60" height="60" />
        <figcaption>PWA 512</figcaption>
    </figure>
    <figure>
        <img src="${dataURL(join(brand, "icon-light.svg"), "image/svg+xml")}" width="60" height="60" />
        <figcaption>top bar / login panel</figcaption>
    </figure>
</div>
</body>
</html>`;

// Feed the real squircle path into the comparison square.
const squirclePath = readFileSync(join(brand, "icon-default.svg"), "utf8").match(
    /<path fill="#9610D6" d="(M[^"]+)"/,
)[1];
const scaled = squirclePath.replace(
    /(-?\d+\.?\d*) (-?\d+\.?\d*)/g,
    (_, x, y) =>
        `${(Number(x) * (108 / 192)).toFixed(2)} ${(Number(y) * (108 / 192)).toFixed(2)}`,
);

const document = html.replace("PLACEHOLDER", scaled);
const { default: playwright } = await import("playwright");
const browser = await playwright.chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
});
const page = await browser.newPage({ viewport: { width: 980, height: 720 }, deviceScaleFactor: 1 });
await page.setContent(document, { waitUntil: "load" });
await page.waitForTimeout(300);
await page.screenshot({ path: join(brand, "preview.png"), fullPage: true });
await browser.close();
console.log("wrote public/images/brand/preview.png");
