/**
 * Round three: the source marks on the code cards.
 *
 * Roye's call — a card only names its source when the code is a conflict to
 * resolve (two sources hold it, or several stored rows were merged into one
 * card). A single-source card draws nothing and keeps no empty slot.
 *
 * The build under test is the app's own static export with the demo flags on,
 * served from 127.0.0.1. Every issuer, account and source comes from the app's
 * synthetic harness (`vault-demo`), codes render as placeholders, no real
 * account is logged in and nothing leaves the machine.
 *
 * Besides the PNGs it reads the live page, because these claims are about what
 * is *absent* and a screenshot alone cannot prove absence:
 *
 * - no single-source card contains a source mark, a mark image or a mark-sized
 *   empty box in its title row;
 * - the merged conflict card still contains both marks and its shared label;
 * - the title row closes up: the issuer name ends where the marks begin, and on
 *   a clean card the name's right edge is where the next item starts;
 * - the toolbar filter and the row's own menu still name the source;
 * - no screen is wider than its viewport at 390 px.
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

const goto = async (page, route, wait = 2200) => {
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

/**
 * What each card's title row contains, read off the live DOM.
 *
 * A source mark is recognised by its accessible label ("shown from N data
 * sources"), which only `SourceMarks` sets. Everything is measured against the
 * card box, so an empty slot left behind would show up as a gap between the
 * issuer name and the next item.
 */
const cards = () =>
    ({
        layout: document.querySelector('[data-testid="vault-card"]')?.getAttribute("data-layout"),
        items: [...document.querySelectorAll('[data-testid="vault-card"]')].map((card) => {
            const marks = card.querySelector('[aria-label*="数据源"], [aria-label*="data sources"]');
            // Both marks live in the labelled stack; each is a tile wrapper.
            const markTiles = marks
                ? [...marks.children].map((el) => {
                      const b = el.getBoundingClientRect();
                      return Math.round(b.width);
                  })
                : [];
            const title = card.querySelector("p.MuiTypography-noWrap");
            const row = title ? title.parentElement : null;
            const children = row ? [...row.children] : [];
            const titleIndex = children.indexOf(title);
            const next = children[titleIndex + 1] ?? null;
            // "one code in both" is the sibling text after the marks themselves.
            const marksParent = marks ? marks.parentElement : null;
            const shared = !!marks && /同一|same|both/i.test(marksParent?.innerText || "");
            return {
                issuer: (title?.innerText || "").trim().slice(0, 24),
                hasMarks: !!marks,
                markCount: markTiles.length,
                markSizes: markTiles,
                sharedLabel: shared,
                marksLabel: marks ? marks.getAttribute("aria-label") : null,
                // The row's own gap after the name: 6 px when nothing sits
                // between the name and the next item, the mark when one does.
                gapAfterTitle: next && title
                    ? Math.round(next.getBoundingClientRect().left - title.getBoundingClientRect().right)
                    : null,
                nextItem: next ? next.tagName.toLowerCase() : null,
                titleClipped: title ? title.scrollWidth > title.clientWidth + 1 : null,
            };
        }),
    });

/** The toolbar's filter and one card's own menu, which must still name the source. */
const sourceStillReachable = async (page) => {
    const filter = await page.locator('[data-testid="source-filter"]').innerText();
    await page.locator('[aria-label="条目操作"]').first().click();
    await page.waitForTimeout(400);
    const menu = await page.locator('[role="menu"]').innerText();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    return {
        filter: filter.replace(/\n+/g, " ").trim(),
        menu: menu.replace(/\n+/g, " ").trim().slice(0, 120),
    };
};

/** The edit form of the single-source card, where the source is named in full. */
const editFormSource = async (page) => {
    await page.locator('[aria-label="条目操作"]').nth(1).click();
    await page.waitForTimeout(400);
    const items = page.locator('[role="menuitem"]');
    const count = await items.count();
    for (let i = 0; i < count; i += 1) {
        const text = (await items.nth(i).innerText()).trim();
        if (/编辑/.test(text)) {
            await items.nth(i).click();
            break;
        }
    }
    await page.waitForTimeout(1200);
    // The form is inline, not a dialog; it names the source on its sync row.
    const form = page.locator("form").first();
    const text = await form.innerText();
    return {
        heading: text.split("\n")[0],
        syncLine: (text.match(/同步[^\n]*/) || [""])[0].slice(0, 120),
        namesSource: /demo\.user@example\.com/.test(text),
    };
};

const record = async (browser, width, height, scheme, route, name, options = {}) => {
    const { context, page, errors } = await open(browser, width, height, scheme);
    await goto(page, route);
    const data = await page.evaluate(cards);
    const extra = options.probe ? await options.probe(page) : null;
    const of = await overflow(page);
    await page.screenshot({
        path: `${shots}/${name}.png`,
        fullPage: !!options.full,
    });
    await context.close();
    return { name, width, scheme, route, layout: data.layout, cards: data.items, extra, overflow: of, errors };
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

            // Grid layout: one card per code, the merged GitHub card first.
            results.push(
                await record(browser, w, h, scheme, "vault-demo", `vault-nosource-${tag}`, {
                    probe: sourceStillReachable,
                    full: true,
                }),
            );

            // Large cards: the same set at the wider layout, which has room for
            // a mark and therefore shows the absence most clearly.
            results.push(
                await record(browser, w, h, scheme, "vault-demo?layout=large", `vault-large-nosource-${tag}`, {
                    full: true,
                }),
            );

            // The edit form of a single-source card still names its source.
            results.push(
                await record(browser, w, h, scheme, "vault-demo", `vault-edit-nosource-${tag}`, {
                    probe: editFormSource,
                }),
            );
        }
    }

    await browser.close();
    writeFileSync(`${shots}/measure-round3.json`, JSON.stringify(results, null, 2));
    console.log(
        JSON.stringify(
            results.map((r) => ({
                name: r.name,
                layout: r.layout,
                overflow: r.overflow.scrollWidth - r.overflow.clientWidth,
                clean: r.cards.filter((c) => !c.hasMarks).length,
                marked: r.cards.filter((c) => c.hasMarks).length,
                conflicts: r.cards
                    .filter((c) => c.hasMarks)
                    .map((c) => `${c.issuer}: ${c.markCount} marks ${JSON.stringify(c.markSizes)}`),
                gaps: [...new Set(r.cards.filter((c) => !c.hasMarks).map((c) => c.gapAfterTitle))],
                extra: r.extra,
                errors: r.errors.length,
            })),
            null,
            1,
        ),
    );
};

void main();
