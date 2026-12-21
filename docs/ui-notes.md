# Auth Workers v0.1 UI（线 B）说明

> 历史说明：Auth Workers 已更名为 OnMe。

本文件记录 `feat/v0.1-ui` 的界面改动、禁用项与阶段、i18n 覆盖和给集成线的接线点。上游设计语言保持不变：沿用 `ente-accounts` 的 `AuthPageShell`/`Button`/`TextField`/`Form`/`ScreenHeader`，沿用 `AuthLayout`、`CodeCard` 的卡片表面、Outfit 字体、圆角、倒计时与复制交互，未引入任何新 UI 框架。

## 1. 页面清单

| 路由 | 用途 |
| --- | --- |
| `/` | 检查管理员会话后进入 `/vault` 或 `/login` |
| `/login` | OnMe 管理员登录 |
| `/vault` | 初始化、解锁、验证码列表、来源筛选、回收站和同步 |
| `/data-sources` | 编辑 KV 与 Ente 数据源、绑定多个账户、管理会话同步 |
| `/login-ente` | 复用 Ente 登录和二次验证 |
| `/export` | 使用已解锁的 KV 备份分区导出和恢复 |
| `/welcome`、`/settings`、`/about` | 欢迎、设置与品牌说明 |

KV 与 Ente Cloud 对等独立，KV 按来源保存同步的验证码副本。密码只用于浏览器内解锁及现有管理员登录。保险库条目和 Ente 会话在浏览器加密后才发给保险库 API。

## 2. 品牌改动点

- 文档标题统一为 `aw_title`（Auth Workers），不再用上游 `title_auth`（Ente Auth）。`pages/_app.tsx` 在 i18n 就绪前也用 `appBrandName` 兜底。
- 顶栏图标由 `images/app-icons/auth.svg` 换成本地新增的 `images/app-icons/auth-workers.svg`（自绘，未复制上游图形），`alt` 置空以免重复朗读；品牌名在欢迎页与关于页以文字呈现。
- 顶栏右上角由上游的 Ente 账号菜单换成应用自身的「设置 / 退出登录」菜单（`primitives.SettingsMenu`）。这不是移除功能：Ente 身份在这里没有意义，本部署只有一个管理员账号。
- 主页面底部由上游“Get the app”移动端引导换成 `DataSourceFooter`：说明验证码只读、编辑在 Ente 应用内完成，并提供数据源与设置入口。空状态用它替代上游的 `EmptyState`。
- 关于页明确写出：独立项目、非 Ente 产品、不由 Ente 运营；保留上游版权行 `Copyright (c) 2022 Ente Technologies Private Limited`、AGPL-3.0 许可入口、上游项目链接，源码链接指向 `chuyiyue/AuthWorkers`（占位，仓库地址确定后无需改代码，见 `brand.ts`）。
- 未加入任何第三方统计、远程账号图标查询或远程字体；名称首字母头像由 issuer 字符串本地哈希生成。

## 3. Ente 验收

读取及会话复用使用官方 Ente API。Ente 写删能力仍为关闭状态，开启依赖专用测试账号验证互操作与删除。

## 4. i18n 覆盖

新增文案不放 `web/packages/base/locales`：那是 Crowdin 同步的上游文件，改动会在下次同步被覆盖。改为 `apps/auth/src/i18n/{enUS,zhCN,zhTW}.ts`，在 `_app.tsx` i18n 就绪后用 `i18n.addResourceBundle` 合并，键前缀 `aw_`。

- 覆盖：101 个 `aw_` 键，简中／繁中／英文三份齐备，无空值、无缺键（构建前用脚本核对过三份键集合完全一致）。
- 另外补了 6 个上游键的中文：`auth_load_codes_failed`、`auth_copy_code_failed`、`auth_extension_sign_in_expired`、`auth_extension_restart_sign_in`、`auth_extension_open_codes`、`auth_extension_signed_in`。这 6 个键在 `zh-CN`/`zh-TW` 的上游文件里是空字符串，`returnEmptyString: false` 会让它们回落英文；本文件在应用侧补齐，不落英文占位。
- 未翻译：上游其余 1290+ 键不属于本线范围，简体／繁体缺口照旧由 Crowdin 负责。`accounts` 上游登录页（`/login-ente`）使用上游文案，其简体繁体缺口同样归 Crowdin，本线未改动。
- 文案纪律：用户可见字符串结尾不加句号；长说明折进 `InfoHint`（ⓘ 气泡）；按钮有禁用态、处理中（`loadingMessage`）与结果（复制成功／失败、登录失败分类提示）。下拉菜单 `anchorOrigin`/`transformOrigin` 统一向下左开（数据源筛选）或向下右开（顶栏菜单），选中项在右侧打勾。

## 5. 给集成的接线说明

1. **contract 统一**：`apps/auth/src/components/auth-workers/contract.ts` 是本地镜像。线 A 的 `web/apps/auth/src/services/auth-workers/contract.ts` 合入后，把该文件改为 `export * from "@/services/auth-workers/contract";`（保留 `SyncStatusComponent` 类型，若线 A 已导出则删掉本文件的同名声明）。`ReadonlyEntryView.tags` 在本文件里是可选字段，以便严格按约定形状构造的值也能赋值；约定本身带上 `tags` 后删掉可选性。
2. **SyncStatus 挂载点**：`components/auth-workers/DataSourcesPage.tsx` 中 `const SyncStatus = PlaceholderSyncStatus;` 一行是唯一挂载点，props 为 `{ status: EnteReadonlyStatus }`。替换为线 A 的 `SyncStatus` 即可，其余布局不用动。占位组件只读 `status` 的字段，不触碰任何密钥。
3. **数据来源**：`components/auth-workers/demo.ts` 是唯一合成数据来源（`demoReadonlyStatus`、`demoSyncingStatus`、`demoReadonlyEntries`、`demoSecret`）。接真数据后逐个替换 import；凡是展示合成数据的位置都同时渲染 `aw_sample_data`（“示例数据，并非来自真实账号”），接真数据时一并删掉该提示。
4. **管理员 API**：`components/auth-workers/api.ts` 固定调用 `/api/v1/auth/{login,session,logout}`，请求体 `{username,password}`、信封 `{success,data}` / `{success:false,error:{code,message}}`。线 C 若改路径或信封，只改这一个文件。401/403 视为未登录，429 单独提示限流，其余按通用错误处理。
5. **会话守卫**：所有登录后路由都用 `RequireAdminSession` 包一层；`useAdminSession` 只在挂载时查一次 `GET /api/v1/auth/session`，未登录时 `router.replace("/login")`。会话不落 `localStorage`，密码只存在于组件 state 且在提交成功后立即清空，不进 URL、日志或缓存（`cache: "no-store"`）。

## 6. 验证与已知问题

本地验证（box3，`web` 工作区）：

- `npx tsc --noEmit -p apps/auth/tsconfig.json`：28 个基线错误中的 8 个仍在，全部来自未构建的 WASM 包（`packages/wasm/*/pkg` 缺失）与 `packages/accounts/pages/generate.tsx`；`apps/auth` 内 0 错误。
- `npx eslint --max-warnings 0 apps/auth/src`：7 个错误，与改动前基线完全一致（`auth-page-config.ts` 1 个、`services/{extension,recovery-key,remote}.ts` 6 个）。新增文件 0 错误。根因是上游 `services/remote.ts` 里 `getAuthenticatorKey` 经 `decryptBox`（WASM）返回 `any`，属 `services/**`，本线不改。
- `npx prettier --check apps/auth/src`：通过。
- `npx vitest --run --root apps/auth`：6 通过 / 8 失败，与改动前一致。失败集中在 `tests/extension-cache.test.ts`，原因是 `src/services/extension-cache.ts` 使用 `navigator.locks`，而该 app 没有 vitest 配置声明 jsdom 环境，node 环境下 `navigator.locks` 为 `undefined`。属上游测试与上游服务代码，本线未改动。
- 未做浏览器端联调：box3 上跑 Next dev/build 需要完整 WASM 构建（磁盘仅剩约 2.5 GiB），构建走 CI。页面渲染、登录流程的实际点击链路需在 CI 产物上复验。

已知缺口：`/login-ente` 复用上游登录页后，上游登录成功默认跳 `appHomeRoute`（`/auth`），不会自动回到“绑定完成后”的界面；真正的绑定状态与跳转由线 A 的只读链路决定，本线只保证顺序（先管理员登录、再 Ente 登录）。
