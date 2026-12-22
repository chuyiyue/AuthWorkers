/**
 * Toolbar unification: captures and measurements.
 *
 * The build under test is the app's own static export with the demo flags on,
 * served from 127.0.0.1. Every account, code and source on screen comes from
 * the app's synthetic harness (`vault-demo`), no real account is logged in and
 * nothing leaves the machine.
 *
 * Besides the PNGs it reads the live page, so the claims in the brief are
 * checked rather than looked at: every control on the toolbar strip must be the
 * same height and the same radius, the strip must sit on one centre line, no
 * page may be wider than its viewport at 390 px, and neither the search prompt
 * nor the source label may be clipped.
 */
const { chromium } = require("/data/workspace/toolbar-unify-wt/web/node_modules/playwright");
const { writeFileSync } = require("node:fs");

const base = "http://127.0.0.1:4791";
const shots = "/data/workspace/toolbar-unify-wt/toolbar-shots";

const open = async (browser, width, height, scheme, scale = 2) => {
    const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: scale,
        colorScheme: scheme,
        isMobile: width < 500,
        hasTouch: width < 500,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text().slice(0, 200));
    });
    page.on("pageerror", (e) => errors.push("pageerror: " + String(e).slice(0, 300)));
    return { context, page, errors };
};

const goto = async (page, route, wait = 2200) => {
    const [path, query] = route.split("?");
    const url = `${base}/${path}.html${query ? "?" + query : ""}`;
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(wait);
};

/** Nothing may scroll sideways. */
const overflow = (page) =>
    page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        widest: [...document.querySelectorAll("body *")]
            .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
            .slice(0, 5)
            .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`),
    }));

/**
 * The vault toolbar strip: search field, source dropdown, layout switch, and
 * the app bar's own controls above it.
 */
const toolbarGeometry = (page) =>
    page.evaluate(() => {
        const round = (n) => Math.round(n * 100) / 100;
        const describe = (label, el) => {
            if (!el) return { label, missing: true };
            const box = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return {
                label,
                height: round(box.height),
                width: round(box.width),
                top: round(box.top),
                centerY: round(box.top + box.height / 2),
                radius: s.borderTopLeftRadius,
                background: s.backgroundColor,
                borderColor: s.borderTopColor,
                text: el.innerText.replace(/\n+/g, " ").trim().slice(0, 40),
            };
        };

        const sourceButton = document.querySelector('[data-testid="source-filter"]');
        const group = document.querySelector('[role="radiogroup"]');
        const searchInput = document.querySelector('input[aria-label]');
        const searchBox = searchInput ? searchInput.closest("div").parentElement : null;

        const header = document.querySelector("header");
        const headerButtons = header ? [...header.querySelectorAll("button")] : [];

        return {
            controls: [
                describe("search", searchBox),
                describe("source", sourceButton),
                describe("segmented-outer", group),
                describe("segmented-inner", group ? group.querySelector('[role="radio"]') : null),
            ],
            appBar: headerButtons.map((b, i) =>
                describe(
                    `appbar-button-${i}:${(b.getAttribute("aria-label") || "").slice(0, 16)}`,
                    b,
                ),
            ),
            appBarHeight: header ? round(header.getBoundingClientRect().height) : null,
        };
    });

/** Whether a control's text is being cut, measured against its own box. */
const clipping = (page) =>
    page.evaluate(() => {
        const out = [];
        const check = (label, el) => {
            if (!el) return;
            const cut = el.scrollWidth > el.clientWidth + 1;
            out.push({
                label,
                text: (el.innerText || el.value || "").trim().slice(0, 30),
                clientWidth: el.clientWidth,
                scrollWidth: el.scrollWidth,
                clipped: cut,
            });
        };
        check("source-label", document.querySelector('[data-testid="source-filter"]'));
        const input = document.querySelector("input[placeholder]");
        if (input) {
            out.push({
                label: "search-placeholder",
                text: input.placeholder,
                placeholderClipped: input.scrollWidth > input.clientWidth + 1,
                clientWidth: input.clientWidth,
                scrollWidth: input.scrollWidth,
            });
        }
        return out;
    });

const record = async (browser, width, height, scheme, route, name) => {
    const { context, page, errors } = await open(browser, width, height, scheme);
    await goto(page, route);
    const geometry = await toolbarGeometry(page);
    const clip = await clipping(page);
    const of = await overflow(page);
    await page.screenshot({
        path: `${shots}/${name}.png`,
        fullPage: false,
    });
    await context.close();
    return { name, width, scheme, route, geometry, clipping: clip, overflow: of, errors };
};

const main = async () => {
    // The machine already carries a Chromium; Playwright's own download would
    // not fit the disk, and the system build is the same engine.
    const browser = await chromium.launch({
        executablePath: "/usr/bin/chromium",
        args: ["--no-sandbox"],
    });
    const results = [];
    const sizes = [
        [1280, 900],
        [390, 844],
    ];
    const schemes = ["light", "dark"];
    for (const [w, h] of sizes) {
        for (const scheme of schemes) {
            const tag = `${w}-${scheme}`;
            results.push(
                await record(browser, w, h, scheme, "vault-demo", `vault-${tag}`),
            );
            results.push(
                await record(browser, w, h, scheme, "vault-demo?layout=large", `vault-large-${tag}`),
            );
            results.push(
                await record(browser, w, h, scheme, "settings-demo", `settings-${tag}`),
            );
            results.push(
                await record(browser, w, h, scheme, "data-sources-demo", `sources-${tag}`),
            );
        }
    }
    await browser.close();
    writeFileSync(`${shots}/measure.json`, JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results.map((r) => ({
        name: r.name,
        overflow: r.overflow.scrollWidth - r.overflow.clientWidth,
        controls: r.geometry.controls,
        appBar: r.geometry.appBar,
        clipping: r.clipping,
        errors: r.errors.length,
    })), null, 2));
};

void main();
