const assert = require("node:assert/strict");
const { createReadStream } = require("node:fs");
const { mkdir, stat } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../out");
const output = process.env.SHOT_DIR ?? "/data/workspace/global-optimize-shots";
const mime = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".wasm": "application/wasm",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
};

const pages = [
    ["login", "/login-demo", /Sign in|登录|登入/i],
    ["vault", "/vault-demo", '[data-testid="vault-card"]'],
    [
        "vault-empty",
        "/vault-demo?empty=1",
        /No codes yet|还没有验证码|還沒有驗證碼/,
    ],
    ["settings", "/settings-demo", /Settings|设置|設定/i],
    ["data-sources", "/data-sources-demo", "#sync-history"],
    ["export", "/export-demo", /Export and backup|导出与备份|匯出與備份/i],
    ["trash", "/vault-demo?panel=trash", /Trash|回收站|回收筒/i],
    ["passkey", "/login-ente-demo?passkey=1", /Verify the passkey|Passkey/i],
];

const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    if (pathname.startsWith("/api/")) {
        response.writeHead(503, { "Content-Type": "application/json" });
        response.end("{}");
        return;
    }
    const requested = path.resolve(root, `.${pathname}`);
    const file =
        pathname === "/"
            ? path.join(root, "index.html")
            : path.extname(requested)
              ? requested
              : `${requested}.html`;
    const info =
        file.startsWith(root + path.sep) &&
        (await stat(file).catch(() => undefined));
    if (!info?.isFile()) {
        response.writeHead(404).end();
        return;
    }
    response.writeHead(200, {
        "Content-Type": mime[path.extname(file)] ?? "application/octet-stream",
    });
    createReadStream(file).pipe(response);
});

async function main() {
    await mkdir(output, { recursive: true });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
        args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars"],
    });
    try {
        for (const width of [1280, 390]) {
            for (const [name, route, ready] of pages) {
                const page = await browser.newPage({
                    viewport: { width, height: width === 390 ? 844 : 900 },
                    locale: "zh-CN",
                });
                const errors = [];
                page.on("pageerror", (error) => errors.push(error.message));
                await page.route("**/*", (request) =>
                    request.request().url().startsWith(base)
                        ? request.continue()
                        : request.abort(),
                );
                await page.goto(base + route);
                const marker =
                    typeof ready === "string"
                        ? page.locator(ready)
                        : page.getByText(ready);
                await marker.first().waitFor({ timeout: 30000 });
                if (name === "export") {
                    await page
                        .locator("#webdav-url")
                        .fill("https://backup.example/dav");
                }
                await page.evaluate(() => document.fonts.ready);
                const scrollWidth = await page.evaluate(
                    () => document.documentElement.scrollWidth,
                );
                assert.equal(scrollWidth, width, name);
                const filename = `${name}-${width}.png`;
                await page.screenshot({
                    path: path.join(output, filename),
                    fullPage: true,
                    mask: [page.locator("[data-demo-mask]")],
                });
                assert.deepEqual(errors, [], name);
                console.log(`${filename} ${scrollWidth}px, 0 page errors`);
                await page.close();
            }
        }

        const page = await browser.newPage();
        await page.route("**/api/**", (route) =>
            route.fulfill({
                status: route.request().url().endsWith("/auth/session")
                    ? 200
                    : 503,
                json: { data: { username: "demo" } },
            }),
        );
        for (const legacy of ["/welcome", "/welcome?guide=1", "/about"]) {
            await page.goto(base + legacy);
            await page.waitForURL(`${base}/vault`);
            console.log(`${legacy} → /vault`);
        }
        await page.goto(`${base}/vault?panel=sync`);
        await page.waitForURL(`${base}/data-sources#sync-history`);
        await page.locator("#sync-history").waitFor();
        console.log("/vault?panel=sync → /data-sources#sync-history");
    } finally {
        await browser.close();
        server.close();
    }
}

main().catch((error) => {
    console.error(error);
    server.close();
    process.exitCode = 1;
});
