import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
    displaySourceName,
    grantLines,
    type CardSource,
    type GrantCopy,
} from "../src/components/auth-workers/mcp-card";
import { enUS } from "../src/i18n/enUS";
import { mcpEnUS, mcpZhCN, mcpZhTW } from "../src/i18n/mcp";
import { vaultEnUS, vaultZhCN, vaultZhTW } from "../src/i18n/vault";
import { zhCN } from "../src/i18n/zhCN";
import { zhTW } from "../src/i18n/zhTW";

/**
 * The credential card after the 22:43 clutter report: one line of last-use
 * text, source labels instead of the bound email, and a short scope.
 */

const page = readFileSync(
    join(import.meta.dirname, "../src/components/auth-workers/McpPage.tsx"),
    "utf8",
);

const copy = (locale: "zh-CN" | "zh-TW" | "en-US"): GrantCopy => {
    const mcp =
        locale === "zh-CN" ? mcpZhCN : locale === "zh-TW" ? mcpZhTW : mcpEnUS;
    const vault =
        locale === "zh-CN"
            ? vaultZhCN
            : locale === "zh-TW"
              ? vaultZhTW
              : vaultEnUS;
    const app = locale === "zh-CN" ? zhCN : locale === "zh-TW" ? zhTW : enUS;
    return {
        vault: vault.aw_datasource_kv_name,
        ente: app.aw_datasource_ente_name,
        all: mcp.aw_mcp_source_all,
        untagged: mcp.aw_mcp_untagged,
        none: mcp.aw_mcp_grant_none,
    };
};

const vault: CardSource = { sourceId: "kv", name: "Vault", type: "kv" };
const ente: CardSource = {
    sourceId: "6f1c0a2e-1f1e-4c1a-9b4e-1a2b3c4d5e02",
    name: "bound.account@example.com",
    type: "ente",
};

test("a source email is drawn as the default name in all three locales", () => {
    for (const locale of ["zh-CN", "zh-TW", "en-US"] as const) {
        const names = copy(locale);
        expect(displaySourceName(vault, names)).toBe(names.vault);
        expect(displaySourceName(ente, names)).toBe(names.ente);
        expect(displaySourceName({ ...ente, name: ente.sourceId }, names)).toBe(
            names.ente,
        );
        expect(displaySourceName({ ...ente, name: "个人" }, names)).toBe("个人");
        expect(displaySourceName({ ...vault, name: "保险库" }, names)).toBe(
            "保险库",
        );
    }
    expect(copy("zh-CN").vault).toBe("保险库");
    expect(copy("zh-TW").vault).toBe("保險庫");
    expect(copy("en-US").vault).toBe("Vault");
    expect(copy("zh-CN").ente).toBe("Ente Auth");
});

test("scope is one short line per source and does not repeat the long phrase", () => {
    const zh = copy("zh-CN");
    expect(
        grantLines(
            [
                { sourceId: "kv", mode: "all" },
                { sourceId: ente.sourceId, mode: "all" },
                { sourceId: "kv", mode: "tags", tags: ["work"] },
            ],
            [vault, ente],
            zh,
        ),
    ).toEqual(["保险库 · 全部", "Ente Auth · 全部"]);
    expect(
        grantLines(
            [
                {
                    sourceId: "kv",
                    mode: "tags",
                    tags: ["work", "work"],
                    includeUntagged: true,
                },
            ],
            [{ ...vault, name: "保险库" }, { ...ente, name: "个人" }],
            zh,
        ),
    ).toEqual(["保险库 · work"]);
    expect(
        grantLines(
            [{ sourceId: ente.sourceId, mode: "tags", tags: ["money", "work"] }],
            [{ ...ente, name: "个人" }],
            zh,
        ),
    ).toEqual(["个人 · money, work"]);
    expect(grantLines([], [], zh)).toEqual([zh.none]);

    const en = copy("en-US");
    expect(
        grantLines([{ sourceId: "kv", mode: "all" }], [vault], en),
    ).toEqual(["Vault · All"]);
    const tw = copy("zh-TW");
    expect(
        grantLines([{ sourceId: "kv", mode: "all" }], [vault], tw),
    ).toEqual(["保險庫 · 全部"]);
    for (const line of [
        ...grantLines(
            [
                { sourceId: "kv", mode: "all" },
                { sourceId: ente.sourceId, mode: "tags", tags: ["work"] },
            ],
            [vault, ente],
            zh,
        ),
    ]) {
        expect(line).not.toContain("全部验证码");
        expect(line).not.toContain("仅标签");
        expect(line).not.toContain("@");
    }
});

test("last use is one line of text, not a chip plus a created stamp", () => {
    const row = page.slice(
        page.indexOf("const CredentialRow"),
        page.indexOf("const CredentialForm"),
    );
    expect(row).toContain('t("aw_mcp_last_used"');
    expect(row).toContain('t("aw_mcp_never_used")');
    expect(row).not.toContain("aw_mcp_created");
    expect(row).not.toContain("aw_mcp_grant_all");
    expect(row).not.toContain("aw_mcp_grant_tags");
    expect(row).not.toContain('label={t("aw_mcp_last_used"');
    expect(row).not.toContain('label={t("aw_mcp_never_used")');
    expect(mcpZhCN.aw_mcp_last_used).toBe("上次使用 {{time}}");
    expect(mcpZhTW.aw_mcp_last_used).toBe("上次使用 {{time}}");
    expect(mcpEnUS.aw_mcp_last_used).toBe("Last used {{time}}");
    expect(mcpZhCN.aw_mcp_source_all).toBe("全部");
    expect(mcpZhTW.aw_mcp_source_all).toBe("全部");
    expect(mcpEnUS.aw_mcp_source_all).toBe("All");
});
