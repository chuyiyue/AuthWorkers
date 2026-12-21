// Screenshot run for the export/backup page (line B).
//
// Drives the demo harness route on the dev server and captures the states the
// brief asks for: the export page, backup creation and the restore preview, at
// 1440x900 and 390x844, plus the WebDAV panel and the gated Ente row.
//
// Every check prints PASS/FAIL so the run also proves the page behaves, not
// only that it renders.
import { chromium } from "/data/workspace/auth-workers/repo-v02-ui/web/node_modules/playwright-core/index.mjs";
import fs from "node:fs";

const BASE = "http://localhost:3105/export-demo";
const OUT = "/data/workspace/auth-workers/repo-v02-ui/export-shots";
const results = [];
const views = [];
const check = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " :: " + detail : ""}`);
};

const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
});

const open = async (viewport, theme = "light") => {
    const ctx = await browser.newContext({
        viewport,
        locale: "zh-CN",
        colorScheme: theme,
        deviceScaleFactor: 1,
        acceptDownloads: true,
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => {
        if (m.type() === "error" && !m.text().includes("hmr")) errors.push(m.text());
    });
    await page.addInitScript((locale) => localStorage.setItem("locale", locale), "zh-CN");
    await page.goto(`${BASE}?theme=${theme}&locale=zh-CN`, { waitUntil: "networkidle", timeout: 180000 });
    await page.waitForSelector("text=导出与备份", { timeout: 60000 });
    await page.waitForTimeout(1200);
    return { ctx, page, errors };
};

const shot = async (page, name) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log("shot", name);
};

/**
 * Captures the frame around an element rather than the top of the page: a
 * full-page shot of this screen is 3000px tall and unreadable at a glance, and
 * a top-of-page shot of a card three sections down shows only the header. The
 * page is scrolled so the element sits `offset` px below the top, then the
 * viewport is captured as-is.
 */
const shotAt = async (page, name, selector, offset = 120) => {
    const y = await page.evaluate(({ selector, offset }) => {
        const el = document.querySelector(selector);
        if (!el) return undefined;
        const top = el.getBoundingClientRect().top + window.scrollY;
        return Math.max(0, Math.round(top - offset));
    }, { selector, offset });
    if (y === undefined) throw new Error(`no element for ${selector}`);
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log("shot", name, `@${y}px`);
};

/**
 * Like `shotAt`, but the anchor is a locator rather than an id: a status line or
 * an error message has no id and is still the thing the screenshot is about.
 */
const shotNear = async (page, name, selector, offset = 200) => {
    const box = await page.locator(selector).first().boundingBox();
    if (!box) throw new Error(`no element for ${selector}`);
    const y = await page.evaluate(
        ({ top, offset }) => Math.max(0, Math.round(top + window.scrollY - offset)),
        { top: box.y, offset },
    );
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log("shot", name, `@${y}px`);
};

/**
 * Measures horizontal overflow over the whole document without a phone-sized
 * viewport ever being wider than the device. The screenshot viewport is 390px,
 * so `scrollWidth` on it reports the overflow a phone user would actually see.
 */
const overflow = async (page) =>
    await page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth - root.clientWidth;
    });

const text = (page) => page.innerText("body");
const scrollTo = async (page, selector) => {
    await page.locator(selector).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
};

// ---------------------------------------------------------------- desktop
{
    const { ctx, page, errors } = await open({ width: 1440, height: 900 });
    const body = await text(page);

    check("page renders its title", /导出与备份/.test(body));
    check("plaintext warning is present before any action", /明文导出有风险/.test(body));
    check("the warning body comes from the core key", /任何拿到它的人都能打开/.test(body));
    check("KV source is read", /KV 保险库/.test(body) && /5 条/.test(body));
    check("summary counts trashed and unsynced entries", /回收站 1 条/.test(body) && /未同步 1 条/.test(body));
    check(
        "Ente official export row is disabled with its reason",
        /Ente 官方加密 JSON/.test(body) && /等待使用真实 Ente 账号验收/.test(body),
    );
    const gatedDisabled = await page
        .locator('input[type="radio"][value="ente-encrypted"]')
        .isDisabled();
    check("the gated radio cannot be selected", gatedDisabled);
    check("no page errors on first render", errors.length === 0, errors.slice(0, 2).join(" / "));
    await shot(page, "desktop-01-export-page");

    // Backup creation: choose a password, watch the strength hint, then export.
    await page.locator("#backup-password").fill("harbor violin cactus marble");
    await page.locator("#backup-password-repeat").fill("harbor violin cactus marble");
    await page.waitForTimeout(400);
    const withPassword = await text(page);
    check("password confirmation is acknowledged", /两次输入的密码一致/.test(withPassword));
    check("strength hint reacts to a long password", /强/.test(withPassword));
    await shotAt(page, "desktop-02-backup-create", "#backup-password", 260);

    const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 60000 }),
        page.getByRole("button", { name: "导出并下载" }).click(),
    ]);
    const suggested = download.suggestedFilename();
    check(
        "download name carries the source, format and date",
        /^auth-workers-all-authbackup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[0-9a-f]{8}\.authbackup$/.test(
            suggested,
        ),
        suggested,
    );
    const saved = `/tmp/desktop-export.authbackup`;
    await download.saveAs(saved);
    const envelope = JSON.parse(fs.readFileSync(saved, "utf8"));
    check(
        "the file is an encrypted envelope, not readable entries",
        envelope.format === "auth-workers-backup" && !!envelope.ciphertext && !("entries" in envelope),
        Object.keys(envelope).join(","),
    );
    await page.waitForTimeout(600);
    check(
        "export reports success with the file name and its count",
        /已下载 auth-workers-all-authbackup-.*，共 5 条/.test(await text(page)),
        (await text(page)).split("\n").find((l) => l.startsWith("已下载")) ?? "",
    );
    await shotNear(page, "desktop-03-backup-exported", "text=/^已下载/", 300);

    // Restore preview: feed the file just produced back in with its password.
    await page.getByRole("button", { name: "选择文件" }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.locator('input[type="file"]').setInputFiles(saved);
    await page.locator("#restore-password").fill("harbor violin cactus marble");
    await page.getByRole("button", { name: "预览", exact: true }).click();
    await page.waitForTimeout(2500);
    const preview = await text(page);
    check("restore preview detects the container format", /识别到的格式: authbackup/.test(preview));
    check("preview counts new rows", /新增/.test(preview));
    check("preview counts the trashed row", /回收站条目/.test(preview));
    await shotAt(page, "desktop-04-restore-preview", "#restore-password", 380);

    // Wrong password must be a readable failure, not a blank plan.
    await page.locator("#restore-password").fill("wrong-password");
    await page.getByRole("button", { name: "预览", exact: true }).click();
    await page.waitForTimeout(2500);
    const wrong = await text(page);
    check(
        "a wrong password is reported in words",
        /无法读取|密码错误|Incorrect backup password/.test(wrong),
        wrong.split("\n").find((l) => /密码|无法读取/.test(l)) ?? "",
    );
    await shotNear(page, "desktop-05-restore-wrong-password", "#restore-password", 320);

    // WebDAV panel: the known CORS block must surface as a real error.
    await page.locator("#webdav-username").fill("demo");
    await page.locator("#webdav-password").fill("demo");
    await scrollTo(page, "#webdav-url");
    await page.getByRole("button", { name: /^上传备份$/ }).first().click();
    await page.waitForTimeout(1500);
    await shotNear(page, "desktop-06-webdav-target", "#webdav-url", 260);

    // Plaintext export: needs its acknowledgement before the button enables.
    await page.locator('input[type="radio"][value="json"]').check();
    await page.waitForTimeout(400);
    const plaintextBody = await text(page);
    check("plaintext format asks for a confirmation", /我明白该文件会暴露其中的全部密钥/.test(plaintextBody));
    await shotNear(page, "desktop-07-plaintext-confirm", 'input[type="radio"][value="json"]', 300);
    await ctx.close();
}

// ---------------------------------------------------------------- dark
{
    const { ctx, page } = await open({ width: 1440, height: 900 }, "dark");
    await shot(page, "desktop-08-dark");
    await ctx.close();
}

// ---------------------------------------------------------------- mobile
for (const [name, theme] of [
    ["mobile-01-export-page", "light"],
    ["mobile-02-dark", "dark"],
]) {
    const { ctx, page } = await open({ width: 390, height: 844 }, theme);
    const body = await text(page);
    check(`${name}: the page renders on a phone`, /导出与备份/.test(body));
    const over = await overflow(page);
    check(`${name}: nothing overflows horizontally`, over <= 1, `overflow=${over}px`);
    if (over > 1) {
        const widest = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            return [...document.querySelectorAll("main *")]
                .map((el) => ({
                    tag: el.tagName,
                    text: (el.textContent ?? "").slice(0, 40),
                    right: Math.round(el.getBoundingClientRect().right),
                }))
                .filter((box) => box.right > vw + 1)
                .slice(0, 5);
        });
        console.log("WIDEST", JSON.stringify(widest));
    }
    await shot(page, name);
    await ctx.close();
}

{
    const { ctx, page } = await open({ width: 390, height: 844 });
    await page.locator('input[type="radio"][value="authbackup"]').check();
    await page.locator("#backup-password").fill("harbor violin cactus marble");
    await page.locator("#backup-password-repeat").fill("harbor violin cactus marble");
    await page.waitForTimeout(400);
    await shotAt(page, "mobile-03-backup-create", "#backup-password", 200);

    const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 60000 }),
        page.getByRole("button", { name: "导出并下载" }).click(),
    ]);
    const saved = `/tmp/mobile-export.authbackup`;
    await download.saveAs(saved);

    await page.getByRole("button", { name: "选择文件" }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.locator('input[type="file"]').setInputFiles(saved);
    await page.locator("#restore-password").fill("harbor violin cactus marble");
    await page.getByRole("button", { name: "预览", exact: true }).click();
    await page.waitForTimeout(2500);
    await shotAt(page, "mobile-04-restore-preview", "#restore-password", 320);

    await shotAt(page, "mobile-05-webdav-target", "#webdav-url", 60);
    await ctx.close();
}

fs.writeFileSync("/tmp/export-shot-results.json", JSON.stringify(results, null, 2));
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
await browser.close();
