/**
 * Capability flags for the v0.1 scaffold.
 *
 * Flags are declared here and can only be changed by editing
 * this file. There is deliberately no environment, KV or request-based override:
 * a flag flips only inside a reviewed change that also records the acceptance
 * evidence for its `enableWhen` condition. See `docs/upstream-audit.md`
 * ("阻塞和默认关闭能力") for the source table.
 */

export interface CapabilityFlag {
    enabled: boolean;
    enableWhen: string;
}

export type CapabilityFlags = Record<string, CapabilityFlag>;

const allDisabled = {
    enabled: false,
} as const;

/**
 * Declaration order matches the table in `docs/upstream-audit.md`. Grouped
 * entries in that table are listed here as separate flags so that each one can
 * be enabled independently.
 */
export const capabilities: CapabilityFlags = {
    kvVault: {
        enabled: true,
        enableWhen: "绑定 AUTH_KV 并通过独立保险库 API 与客户端加密验收。",
    },
    workersStaticAssetsVerified: {
        ...allDisabled,
        enableWhen: "完成原版构建并验证本地 Workers 的静态路由和 WASM。",
    },
    enteCloudCustomOrigin: {
        ...allDisabled,
        enableWhen: "用 https://auth.oonn.me 验证浏览器 CORS 和官方的认证回调。",
    },
    enteCloudRead: {
        ...allDisabled,
        enableWhen:
            "使用专用测试账号验证官方二次验证、解密一致性、多页及删除。",
    },
    enteIncrementalSync: {
        ...allDisabled,
        enableWhen: "使用专用测试账号验证增量重试与一致性。",
    },
    enteSessionRefresh: {
        ...allDisabled,
        enableWhen: "确认上游提供续期契约并验证失效行为。",
    },
    enteWrite: {
        ...allDisabled,
        enableWhen: "完成双向互操作验收。",
    },
    enteDelete: {
        ...allDisabled,
        enableWhen: "完成删除验收。",
    },
    // Enablement evidence (`docs/upstream-audit.md`, "Passkey 二次验证"): at
    // upstream d4ebed04 the Accounts verify page already accepts
    // `pollOnly=true` for `io.ente.auth.web` with no callback at all, and Museum
    // publishes the sealed response at GET /users/two-factor/passkeys/get-token.
    // Checked 2026-12-21 with synthetic fixtures only, so a real account still
    // owes the acceptance run.
    enteCrossOriginPasskey: {
        enabled: true,
        enableWhen:
            "官方 Polling 交接源码已核对（Accounts pollOnly 分支 + Museum get-token），合成夹具已覆盖回跳与轮询判定；真实账号的 Passkey 二次验证仍待验收。",
    },
    enteSelfHosted: {
        ...allDisabled,
        enableWhen: "验证指定 Museum/Accounts 版本、端点、CORS、回调和解密。",
    },
    steamOtp: {
        ...allDisabled,
        enableWhen: "使用官方客户端与合成测试条目验证参数及验证码一致。",
    },
    enteOfficialExport: {
        ...allDisabled,
        enableWhen: "移动端 TXT 与 v1 加密 JSON 已按固定源码实现。使用 Ente 测试账号验证真实往返后启用。",
    },
    enteCompleteExport: {
        ...allDisabled,
        enableWhen: "核对回收站、损坏条目及全量覆盖。",
    },
};

/**
 * Returns a detached copy so a caller can never mutate the module-level flags.
 */
export const snapshotCapabilities = (): CapabilityFlags =>
    Object.fromEntries(
        Object.entries(capabilities).map(([name, flag]) => [name, { ...flag }]),
    );
