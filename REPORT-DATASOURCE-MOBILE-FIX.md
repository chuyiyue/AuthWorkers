# REPORT-DATASOURCE-MOBILE-FIX: 数据源页手机版修复与底栏清理

分支 `feat/datasource-mobile-fix` → 合并进 `feat/auth-workers-v0.1`。本文件记录 Roye 2026-12-22 03:36 截图里的五个缺陷、修法、全站扫描、验证证据与部署结果。

## 一、交付摘要

| 项 | 值 |
| --- | --- |
| 提交 | `82b0d31daa` fix(auth): data source phone layout, single-line bubble, no bottom bar |
| 分支 | `feat/datasource-mobile-fix`，已推 GitHub |
| 合并 | 快进合并进 `feat/auth-workers-v0.1`，无冲突 |
| 部署标签 | `deploy-20261222-13`（12 已被并行安全审计线占用） |
| Actions | run `50887250836`，success，2m19s |
| 线上 | `https://auth.oonn.me/` 200，`/api/v1/health` 200，`/data-sources` 200 |
| 证据 | `/data/workspace/auth-workers/datasource-fix-shots/`（12 张截图 + `verify-results.json`） |
| 验证 | tsc 干净；data-source-ui 6/6；worker 72/72；Playwright 58/58 |

线上静态包已确认包含新代码：`/_next/static/chunks/2495-27c17a8a3e3b0ee8.js` 中有 `calc(100vw - 24px)` 与 `source-mode`。

## 二、五个缺陷与修法

### 1. 卡片横向溢出，铅笔被挤出屏外，标题/邮箱被截断

**根因**：桌面和手机共用一条不换行的 flex 行。390px 下固定项已经超过内容宽度：

- 36px 图标 + 108px 固定宽气泡 + 30px 同步 + 约 111px 模式按钮 + 30px 解绑 + 30px 编辑 + 间距；
- 文本栈是唯一 `min-width: 0` 的项，被压到 0，后面的控件继续向右侧溢出；
- 实测 `scrollWidth` 392，解绑按钮右边缘到 392，铅笔在 362 之后被裁。

**修法**（`DataSourcesPage.tsx` 的 `DataSourceRow`）：

- 手机两行，桌面一行。第一行：图标、标题/邮箱、状态气泡、铅笔；第二行：同步、模式、解绑，右对齐。
- 用 `flex-wrap: wrap` + `flex-basis: 100%` 把操作行推到第二行；铅笔 `order` 留在第一行，桌面再排到操作之后。
- 每个条目都保留 30px 操作行，连没有操作的 Vault 行也保留，行高严格一致。
- 文本栈 `flex: 1; min-width: 0`，标题/邮箱 `noWrap`，长邮箱只截断，不撑破卡片。
- 分隔线改画在 `::after` 上，不再用 `border-bottom`：边框会给除最后一行外的每行加 1px，这正是两行等高却差 1px 的来源。
- 实测手机行高 78px（桌面 72px），三行完全一致；320px 下也没有横向溢出。

### 2. 模式下拉菜单超出卡片与屏幕

**根因**：触发器本身被第 1 个缺陷推到屏幕外时，菜单锚点也跟着出屏；菜单纸面只有 `minWidth: 240`，没有视口上限。

**修法**（`SourceModeSelect.tsx`，桌面与手机共用）：

- 纸面宽度 `min(260px, calc(100vw - 24px))`，并加 `maxWidth: calc(100vw - 24px)`，任何视口都不会超过屏幕。
- 保持 `anchorOrigin: bottom/right`、`transformOrigin: top/right` 向下打开，右边缘对齐触发器；`marginThreshold={8}` 留出屏幕边距。
- 菜单项改为左文右勾：说明文字占满剩余宽度，选中对号固定在最右 16px 槽位（全站口径）。
- 实测 390px：菜单 `left 13 / right 326`，在触发器下方 5px；320px 同样在屏内。对号右边缘 310，菜单右边缘 326。

### 3. 解绑按钮白底白字

**根因**：`VaultSyncControls.tsx` 里三个按钮都是 MUI 默认 `variant="contained"`。深色主题 `primary.main` 是白色、`contrastText` 是黑色，所以同步/编辑正常。解绑额外写了 `sx={{ color: disconnected ? "text.muted" : "inherit" }}`，把文字颜色覆盖成继承色（深色下白色），背景仍是 `primary.main` 的白色，于是白底白字。

**修法**：

- 解绑改 `color="critical"`，让 contained 按钮使用自己的对比文字；删掉 `color: "inherit"` 与只为它存在的 `disconnected` 变量。
- 文案保持最短名词：`同步` / `编辑` / `解绑`（三语言键未改，`data-source-ui.test.ts` 继续钉住）。
- 实测深色：同步/编辑黑字白底 21:1，解绑白字红底 3.98:1；浅色：同步/编辑白字黑底 21:1，解绑白字红底 3.98:1。全部可见。
- 全站再扫：除这一处外，没有 `Button` 用 `color: "inherit"` 覆盖 contained 按钮；`FocusVisibleButton color="secondary"` 在深浅色都走 `secondary.contrastText`，正常。

### 4. 状态气泡两行挤压

**根因**：气泡固定 `minWidth: 108`（失败态 92）、`maxWidth: 148`，并把状态、条数、时间竖排。390px 下「已同步 / 3 条」被挤成两行。

**修法**（`SyncStatusBubble.tsx`）：

- 改成单行、自适应宽度：圆点 + `已同步 · 3 条 · 06:46`，高度固定 24px，不再用固定 `minWidth`。
- 手机上时间用 CSS `display: none` 隐藏，完整时间仍在 `title` 提示里；桌面行宽足够，时间照常显示。同一份 DOM，两种尺寸，不重复渲染。
- 实测手机气泡高度 24px，单行；桌面显示时间，手机只显示状态与条数。

### 5. 底栏四个按钮三个没用

**决策：去掉底栏。** 理由：

- 顶栏的 `AppMenu` 已经包含数据源、导出与备份、关于、退出登录，底栏是同一组目的地的第二份拷贝；
- 底栏是 `position: fixed`，会覆盖页面底部；去掉后内容不需要再为它预留 80px；
- 保留桌面导航条（`sm+`，真实跳转 + `aria-current` + 选中态）；手机只走顶栏菜单，不再有固定底栏。

**修法**：

- `AppNav.tsx` 删除手机底栏与 `compact` 分支，只保留桌面/平板导航条。
- `SettingsShell.tsx` 与 `VaultPage.tsx` 的手机底部内边距改为 `calc(24px + env(safe-area-inset-bottom))`，内容落在 home indicator 安全区之上，不被遮挡。
- 实测 390px：`nav` 在手机上是 `display: none`，无 fixed 底栏；`main` 底部 24px 内边距，页面高度 844 内容可达底部。

## 三、全站扫描

用 Playwright 对 6 个页面在 390px 与 320px、深色与浅色各跑一遍：

- `data-sources-demo`、`vault-demo`、`export-demo`、`settings-demo`、`about-demo`、`login-demo`；
- 共 24 次横向溢出检查，`document.documentElement.scrollWidth` 全部等于视口宽度，无真实溢出。

同时修了同类的菜单出屏风险：

- `primitives.tsx` 顶栏 `AppMenu`：`minWidth: min(208px, calc(100vw - 24px))`、`maxWidth: calc(100vw - 24px)`、`marginThreshold={8}`；
- `SourceFilter.tsx` 数据源筛选：同上，最小宽 240；
- `VaultCodeCard.tsx` 条目操作菜单：`maxWidth: calc(100vw - 24px)`、`marginThreshold={8}`。

实测 390px 与 320px：顶栏菜单 `left 167/97, right 373/303`，筛选菜单 `left 17, right 255`，全部在屏内。

`login-demo` 有一个 4px 超出屏幕的绝对定位装饰 div，但祖先链全部 `overflow: hidden`，页面 `scrollWidth` 仍等于视口宽度，属于被裁剪的装饰，不是横向滚动；验证脚本对「被裁剪元素」已排除。`settings-demo` 的 `/api/v1/vault/unlock` 501 与 `/api/v1/vault/lock-policy` 404 来自静态截图桩没有 Worker，不是线上行为，也不是应用错误。

## 四、验证

### 类型与单测

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit -p apps/auth/tsconfig.json` | 0 |
| `vitest --run tests/data-source-ui.test.ts` | 6/6 |
| worker `npm run typecheck` | 0 |
| worker `npm test` | 72/72 |
| auth 全量 | 157/158 |

auth 唯一失败是 `tests/extension-cache.test.ts` 的既有失败：在改动前的干净 HEAD `0bd0872b1d` 上同样复现（`issuer: saved` 与期望 `updated` 不符），与本线无关；其余 157 个通过。该测试不参与部署工作流（部署跑的是 Web Auth 构建 + Worker typecheck/test），本次部署成功。

### 浏览器验证

`/data/workspace/auth-workers/datasource-fix-shots/verify-results.json`：**58/58 通过**。覆盖：

- 6 页面 × 390/320 × 深浅色，无横向溢出；
- 390px 三行数据源等高（78px），所有控件右边缘不超过行右边缘；
- 气泡单行（24px）；
- 模式菜单在触发器下方、在视口内、对号在右；
- 同步/编辑/解绑三按钮存在且文字与背景对比可见；
- 手机无固定底栏，`main` 有安全区内边距；
- 顶栏菜单、数据源筛选菜单在 390/320 都在视口内；
- 桌面三行等高（72px），无横向溢出。

截图（12 张）：

- `mobile-390-dark-data-sources.png`、`mobile-390-light-data-sources.png`：底栏处理后的主面板；
- `mobile-390-dark-mode-menu.png`、`mobile-390-light-mode-menu.png`：下拉打开态；
- `desktop-1280-dark-data-sources.png`、`desktop-1280-light-data-sources.png`、`desktop-1280-*-mode-menu.png`：桌面共用组件；
- `mobile-320-*-app-menu.png`、`mobile-320-*-source-filter.png`：窄屏菜单；
- `mobile-390-dark-source-filter.png`、`mobile-390-dark-app-menu.png`：全站菜单扫描。

## 五、并行线协调与合并

开工后按 brief fetch 了最新 `feat/auth-workers-v0.1`。工作期间安全审计线把 `feat/security-audit` 合进 `feat/auth-workers-v0.1`：

- 审计提交 `546a75079a`（SEC-01/02/03/04/06/08/11/12/13/14/16 + 会话撤销）；
- 合并提交 `5123d1a816`，已打 `deploy-20261222-12`；
- 本线工作树随分支更新到该合并提交，我们的改动全部在其之上。

合并前再次 fetch：本线 `1 ahead / 0 behind`，无冲突。合并采用 `--ff-only` 快进，没有覆盖审计线任何改动。部署标签因此避开 12，使用 `deploy-20261222-13`。

**一处必要的截图桩修复**：审计线把 `hasPendingPassword()` 改成读 `vaultPassword`（登录会话密码），而四个 demo 页仍只调用旧的 `setPendingPassword()`（写 `pendingPassword`），导致 19:52 之后的静态截图页无法解锁。生产登录路径本来就调用 `startSession({ password })`，不受影响。本次把 `data-sources-demo`、`vault-demo`、`settings-demo`、`about-demo` 改为 `startSession({ password: demoVaultPassword })`，只改截图桩，不改生产逻辑，截图因此可复现。

## 六、改动文件

界面：

- `web/apps/auth/src/components/auth-workers/DataSourcesPage.tsx`
- `web/apps/auth/src/components/auth-workers/SyncStatusBubble.tsx`
- `web/apps/auth/src/components/auth-workers/SourceModeSelect.tsx`
- `web/apps/auth/src/components/auth-workers/VaultSyncControls.tsx`
- `web/apps/auth/src/components/auth-workers/AppNav.tsx`
- `web/apps/auth/src/components/auth-workers/SettingsShell.tsx`
- `web/apps/auth/src/components/auth-workers/VaultPage.tsx`
- `web/apps/auth/src/components/auth-workers/SourceFilter.tsx`
- `web/apps/auth/src/components/auth-workers/VaultCodeCard.tsx`
- `web/apps/auth/src/components/auth-workers/primitives.tsx`

截图桩：

- `web/apps/auth/src/pages/data-sources-demo.tsx`
- `web/apps/auth/src/pages/vault-demo.tsx`
- `web/apps/auth/src/pages/settings-demo.tsx`
- `web/apps/auth/src/pages/about-demo.tsx`

未改 i18n 文案：`同步` / `编辑` / `解绑` 仍是最短名词，`data-source-ui.test.ts` 的三语言断言继续通过。

## 七、追加：Roye 03:38 主面板截图（来源标志并入标题行 + 卡片收紧）

Roye 03:38 主面板截图指出：来源标志（小 e 图标）单独占了一行，要求放到条目标题（issuer）后面，主面板整体排版收紧。本轮只动 `VaultCodeCard` 与 `VaultPage` 的排版，不碰真实 OTP / Ente 账号，截图全部使用 `vault-demo` 合成数据。

### 改动

- `VaultCodeCard.tsx`：把 `SourceMarks` 从账号下方移到标题行，紧跟 issuer 标题右侧；标题改为单行 flex 行（发行方图标 → issuer 文本 → 来源标志）。issuer 文本 `minWidth: 0` + `noWrap` 可截断，来源标志 `flexShrink: 0`，不会把标题挤掉或另起一行；合并卡片的两个来源标志仍并排重叠，共享文案留在标题右侧。
- 主面板卡片整体收紧：卡片内边距手机 `px 1.75 / pt 1.25 / pb 1.25`、桌面 `px 2 / pt 1.5 / pb 1.5`（原为四边 2 / 1.75）；卡片内段落间距手机 1（8px）、桌面 1.25（10px）（原 1.5 / 12px）；卡片网格间距手机 1（8px）、桌面 1.5（12px）（原 1.5 / 2）；主面板纵向间距手机 1.25、桌面 1.5（原 1.5）。来源标志移除原来的 `mt: 0.25`，不再额外占高。

### 验证

| 检查 | 结果 |
| --- | --- |
| `npx tsc --noEmit -p apps/auth/tsconfig.json` | 0 |
| 相关单测（`data-source-ui` / `entry-grouping` / `vault-dedupe`） | 19/19 |
| auth 全量单测 | 157/158（唯一失败仍是既有 `extension-cache`，与改动前 HEAD 一致） |
| Playwright 主面板检查（`verify-main-panel.json`） | 16/16 通过 |

Playwright 在 390px 与 1280px、深色与浅色四种组合实测：

- 页面 `scrollWidth` 等于视口宽度，零横向溢出；
- 9 张可见卡片全部带来源标志，且标志与 issuer 标题同一行（中心线差 ≤ 6px）、位于标题右侧（`left >= title.right - 1`）；
- 卡片右边缘均在视口内（手机最右 374 / 390，桌面 1264 / 1280）；
- 卡片高度手机 164px（带标签）/ 134px（无标签），桌面 174px / 142px，比改动前收紧。

新增截图（合成数据，存 `/data/workspace/auth-workers/datasource-fix-shots/`）：

- `mobile-390-dark-main-panel.png`、`mobile-390-light-main-panel.png`；
- `desktop-1280-dark-main-panel.png`、`desktop-1280-light-main-panel.png`；
- `verify-main-panel.json`。

### 提交与部署

| 项 | 值 |
| --- | --- |
| 提交 | `0b35480aa5` fix(auth): place source mark beside issuer and tighten main panel cards |
| 分支 | `feat/source-mark-title`，已推 GitHub |
| 合并 | 先 fetch，`feat/auth-workers-v0.1` 为 `0 ahead / 1 behind`，`--ff-only` 快进合并，无冲突；未覆盖安全审计线 |
| 部署标签 | `deploy-20261222-14`（14 为 fetch 后下一个空闲编号） |
| Actions | run `50889916688`，success，2m01s |
| 线上 | `https://auth.oonn.me/` 200，`https://auth.oonn.me/api/v1/health` 200（`{"status":"ok","service":"auth-workers","version":"0.1.0"}`），`/data-sources` 200 |
