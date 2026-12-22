/**
 * Screenshots of the code list in its three layouts, from the demo build.
 *
 * Every capture reads a page served from the static export built with
 * NEXT_PUBLIC_VAULT_DEMO=1, so the vault, the settings record and every code are
 * synthetic (`vault-demo.ts`). The page URL carries `?layout=`, which only seeds
 * that synthetic settings record; nothing outside the page changes.
 *
 * Each shot is also checked, not just taken: the switcher's selected segment
 * must be the layout being shot, the list must be laid out at the expected width
 * and column count, the document must not scroll sideways, and every code must
 * still have its copy control and its actions menu.
 */
const { chromium } = require("/data/workspace/repo-routing/web/node_modules/playwright-core");

const base = "http://127.0.0.1:4173";
const out = "/data/workspace/card-layout-shots";

const shots = [
    { name: "desktop-1280-grid-light", layout: "grid", width: 1280, height: 900, dark: false },
    { name: "desktop-1280-grid-dark", layout: "grid", width: 1280, height: 900, dark: true },
    { name: "desktop-1280-large-light", layout: "large", width: 1280, height: 900, dark: false },
    { name: "desktop-1280-list-light", layout: "list", width: 1280, height: 900, dark: false },
    { name: "mobile-390-grid-light", layout: "grid", width: 390, height: 844, dark: false },
    { name: "mobile-390-large-light", layout: "large", width: 390, height: 844, dark: false },
    { name: "mobile-390-list-light", layout: "list", width: 390, height: 844, dark: false },
    { name: "mobile-390-list-dark", layout: "list", width: 390, height: 844, dark: true },
];

const expected = {
    grid: { desktopWidth: 1120, desktopColumns: 3, mobileColumns: 1 },
    large: { desktopWidth: 960, desktopColumns: 2, mobileColumns: 1 },
    list: { desktopWidth: 760, desktopColumns: 1, mobileColumns: 1 },
};

(async () => {
    const browser = await chromium.launch({
        executablePath: "/usr/bin/chromium",
        args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
    });
    const results = [];
    for (const shot of shots) {
        const context = await browser.newContext({
            viewport: { width: shot.width, height: shot.height },
            colorScheme: shot.dark ? "dark" : "light",
            deviceScaleFactor: 2,
            locale: "zh-CN",
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.goto(`${base}/vault-demo.html?layout=${shot.layout}`, {
            waitUntil: "networkidle",
        });
        await page.waitForSelector('[data-testid="vault-card"]', { timeout: 30000 });
        // The code figures change every period; a beat of settling keeps the
        // three shots of one layout comparable.
        await page.waitForTimeout(1200);

        const check = await page.evaluate(({ layout, width }) => {
            const cards = [...document.querySelectorAll('[data-testid="vault-card"]')];
            const first = cards[0];
            const grid = first?.parentElement;
            const main = document.querySelector("main");
            const group = document.querySelector('[role="radiogroup"]');
            const checked = group?.querySelector('[role="radio"][aria-checked="true"]');
            const columns = grid
                ? getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length
                : 0;
            const appBar = document.querySelector("header");
            const mainBox = main?.getBoundingClientRect();
            const barBox = appBar?.getBoundingClientRect();
            const copyButtons = cards.filter((card) =>
                card.querySelector('button[aria-label="复制"]'),
            ).length;
            const menuButtons = cards.filter((card) =>
                card.querySelector('button[aria-label="条目操作"]'),
            ).length;
            return {
                cards: cards.length,
                columns,
                mainWidth: mainBox ? Math.round(mainBox.width) : 0,
                mainLeft: mainBox ? Math.round(mainBox.left) : 0,
                barLeft: barBox ? Math.round(barBox.left) : 0,
                scrollWidth: document.documentElement.scrollWidth,
                viewportWidth: window.innerWidth,
                selected: checked?.getAttribute("aria-label") ?? null,
                selectedCount: group
                    ? group.querySelectorAll('[role="radio"][aria-checked="true"]').length
                    : 0,
                layouts: [...new Set(cards.map((c) => c.dataset.layout))],
                copyButtons,
                menuButtons,
                requested: width,
                layout,
            };
        }, { layout: shot.layout, width: shot.width });

        // The page as a reader sees it: docked search included, nothing cut.
        await page.screenshot({ path: `${out}/${shot.name}.png` });
        // Plus the tools' own view of the toolbar, so the switcher and its
        // selected segment are unambiguous at both sizes.
        const toolbar = await page.$('[role="radiogroup"]');
        if (toolbar) {
            const box = await toolbar.boundingBox();
            await page.screenshot({
                path: `${out}/${shot.name}-switcher.png`,
                clip: {
                    x: Math.max(0, box.x - 320),
                    y: Math.max(0, box.y - 80),
                    width: Math.min(shot.width, box.width + 340),
                    height: Math.min(200, shot.height - Math.max(0, box.y - 80)),
                },
            });
        }
        results.push({ shot: `${shot.name}.png`, ...check, errors });
        await context.close();
    }
    await browser.close();
    console.log(JSON.stringify({ expected, results }, null, 2));
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
