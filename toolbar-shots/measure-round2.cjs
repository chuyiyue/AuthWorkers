/**
 * Round two: captures and measurements for the toolbar's remaining screens.
 *
 * The build under test is the app's own static export with the demo flags on,
 * served from 127.0.0.1. Every account, code and source on screen comes from
 * the app's synthetic harnesses (`vault-demo`, `export-demo`,
 * `mcp-settings-demo`), no real account is logged in and nothing leaves the
 * machine. Codes render as placeholders in these fixtures, so no real code is
 * ever on screen.
 *
 * Besides the PNGs it reads the live page, so the claims are checked rather
 * than looked at: the MCP mode switch and its tag pills must be the toolbar's
 * 40/12 and 32/8, the export entry search must be the shared 40/12 field, the
 * Ente binding back button must be a 40/12 bar control, the source dropdown
 * must sit on the same surface as the search field beside it, and no screen may
 * be wider than its viewport at 390 px.
 */
const { chromium } = require("/data/workspace/toolbar-unify-wt/web/node_modules/playwright");
const { writeFileSync } = require("node:fs");

const base = "http://127.0.0.1:4791";
const shots = "/data/workspace/toolbar-unify-wt/toolbar-shots";

const open = async (browser, width, height, scheme) => {
    const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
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

const goto = async (page, route, wait = 1800) => {
    const [path, query] = route.split("?");
    await page.goto(`${base}/${path}.html${query ? "?" + query : ""}`, {
        waitUntil: "networkidle",
    });
    await page.waitForTimeout(wait);
};

const overflow = (page) =>
    page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
    }));

/** One measurement helper, injected into each page evaluation. */
const measure = (page, label, fn) => page.evaluate(fn).then((r) => ({ label, ...r }));

const box = `(el) => {
    if (!el) return { label: arguments[1], missing: true };
    const b = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    const round = (n) => Math.round(n * 100) / 100;
    return {
        height: round(b.height),
        width: round(b.width),
        top: round(b.top),
        centerY: round(b.top + b.height / 2),
        radius: s.borderTopLeftRadius,
        background: s.backgroundColor,
        borderColor: s.borderTopColor,
        text: (el.innerText || el.placeholder || "").replace(/\\n+/g, " ").trim().slice(0, 28),
    };
}`;

/**
 * The MCP credential form: every per-source mode switch, its segments, and the
 * tag pills that sit under one of them.
 */
const mcpForm = () =>
    ({
        groups: [...document.querySelectorAll('[role="radiogroup"]')].map((g) => {
            const b = g.getBoundingClientRect();
            const s = getComputedStyle(g);
            const round = (n) => Math.round(n * 100) / 100;
            return {
                height: round(b.height),
                width: round(b.width),
                radius: s.borderTopLeftRadius,
                background: s.backgroundColor,
                segments: [...g.querySelectorAll('[role="radio"]')].map((el) => {
                    const sb = el.getBoundingClientRect();
                    const ss = getComputedStyle(el);
                    return {
                        text: el.innerText.trim().slice(0, 12),
                        height: round(sb.height),
                        radius: ss.borderTopLeftRadius,
                        background: ss.backgroundColor,
                    };
                }),
            };
        }),
        pills: [...document.querySelectorAll('label')]
            .filter((l) => l.querySelector('input[type="checkbox"]'))
            .map((el) => {
                const pb = el.getBoundingClientRect();
                const ps = getComputedStyle(el);
                return {
                    text: el.innerText.trim().slice(0, 12),
                    height: Math.round(pb.height),
                    radius: ps.borderTopLeftRadius,
                };
            }),
    });

/** The export screen's "chosen codes" search: the shared field, or not. */
const exportSearch = () => {
    const input = [...document.querySelectorAll("input")].find((i) =>
        (i.placeholder || "").length > 0 &&
        (i.getAttribute("aria-label") || "").length > 0 &&
        (i.closest("div")?.parentElement?.getBoundingClientRect().width ?? 0) > 100,
    );
    if (!input) return { missing: true };
    const outer = input.closest("div").parentElement;
    const b = outer.getBoundingClientRect();
    const s = getComputedStyle(outer);
    return {
        placeholder: input.placeholder,
        height: Math.round(b.height),
        radius: s.borderTopLeftRadius,
        background: s.backgroundColor,
        borderColor: s.borderTopColor,
        clipped: input.scrollWidth > input.clientWidth + 1,
    };
};

/** The Ente binding notice line: its back control against the line it sits on. */
const bindingBack = () => {
    const back = [...document.querySelectorAll("button")].find((b) =>
        /Back|返回/.test(b.innerText || ""),
    );
    if (!back) return { missing: true };
    const b = back.getBoundingClientRect();
    const s = getComputedStyle(back);
    return {
        text: back.innerText.trim().slice(0, 12),
        height: Math.round(b.height),
        width: Math.round(b.width),
        radius: s.borderTopLeftRadius,
        background: s.backgroundColor,
        colour: s.color,
    };
};

/**
 * The vault toolbar row: the dropdown's surface against the search field's.
 * The two are compared, not just listed, because "same layer" is the claim.
 */
const vaultRow = () => {
    const search = document.querySelector('input[aria-label]');
    const searchBox = search ? search.closest("div").parentElement : null;
    const source = document.querySelector('[data-testid="source-filter"]');
    const group = document.querySelector('[role="radiogroup"]');
    const read = (el) => {
        if (!el) return { missing: true };
        const b = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return {
            height: Math.round(b.height),
            width: Math.round(b.width),
            centerY: Math.round(b.top + b.height / 2),
            radius: s.borderTopLeftRadius,
            background: s.backgroundColor,
            borderColor: s.borderTopColor,
            text: (el.innerText || "").replace(/\n+/g, " ").trim().slice(0, 16),
        };
    };
    const sourceLabel = source;
    return {
        search: read(searchBox),
        source: read(source),
        segmented: read(group),
        sameSurface:
            !!searchBox &&
            !!source &&
            getComputedStyle(searchBox).backgroundColor ===
                getComputedStyle(source).backgroundColor,
        sourceClipped: sourceLabel
            ? sourceLabel.scrollWidth > sourceLabel.clientWidth + 1
            : null,
    };
};

const record = async (browser, width, height, scheme, route, name, options = {}) => {
    const { context, page, errors } = await open(browser, width, height, scheme);
    await goto(page, route);
    if (options.prepare) await options.prepare(page);
    const data = options.probe ? await page.evaluate(options.probe) : null;
    const of = await overflow(page);
    await page.screenshot({ path: `${shots}/${name}.png`, fullPage: !!options.full });
    await context.close();
    return { name, width, scheme, route, data, overflow: of, errors };
};

const main = async () => {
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

            // MCP: the credential form, which holds the mode switches and tags.
            results.push(
                await record(browser, w, h, scheme, "mcp-settings-demo", `mcp-${tag}`, {
                    prepare: async (page) => {
                        await page.getByRole("button", { name: "新建凭据" }).click();
                        await page.waitForTimeout(700);
                        // "By tag" opens the pill row under that source.
                        const tagged = page.locator('[role="radio"]', { hasText: "按标签" }).first();
                        if (await tagged.count()) {
                            await tagged.click();
                            await page.waitForTimeout(500);
                        }
                    },
                    probe: mcpForm,
                }),
            );

            // Export: the entry picker's search box.
            results.push(
                await record(browser, w, h, scheme, "export-demo", `export-${tag}`, {
                    prepare: async (page) => {
                        await page
                            .locator('[role="radio"]', { hasText: "Chosen codes" })
                            .first()
                            .click();
                        await page.waitForTimeout(700);
                    },
                    probe: exportSearch,
                }),
            );

            // Ente binding: the notice line's back control.
            results.push(
                await record(browser, w, h, scheme, "login-ente-demo", `ente-binding-${tag}`, {
                    probe: bindingBack,
                }),
            );

            // Vault: the toolbar row, where the dropdown's surface is compared.
            results.push(
                await record(browser, w, h, scheme, "vault-demo", `vault-${tag}`, {
                    probe: vaultRow,
                }),
            );

            // The dropdown opened, so the light surface is in the capture too.
            results.push(
                await record(browser, w, h, scheme, "vault-demo", `vault-source-menu-${tag}`, {
                    prepare: async (page) => {
                        await page.locator('[data-testid="source-filter"]').click();
                        await page.waitForTimeout(500);
                    },
                    probe: vaultRow,
                }),
            );
        }
    }

    await browser.close();
    writeFileSync(`${shots}/measure-round2.json`, JSON.stringify(results, null, 2));
    console.log(
        JSON.stringify(
            results.map((r) => ({
                name: r.name,
                overflow: r.overflow.scrollWidth - r.overflow.clientWidth,
                data: r.data,
                errors: r.errors.length,
            })),
            null,
            1,
        ),
    );
};

void main();
