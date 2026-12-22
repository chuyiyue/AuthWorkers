# onme 顶栏控件统一

顶栏与工具栏控件收敛到一组令牌：一档高度、一档圆角、一档间距。添加按钮、菜单按钮、搜索框、来源下拉、布局切换现在同高同圆角，基线一致；窄屏不再截断搜索占位与来源标签。功能逻辑、同步/MCP/WebDAV、数据层均未改动。

补扫轮（本文件下半「补扫轮」一节）把上一轮列为「未做」的同类控件也收口：MCP 凭据表单的模式分段与标签胶囊、导出条目搜索框、数据源绑定页返回按钮、主页来源下拉的底色层次。`VaultEntryForm` 同步目标行经复核不是顶栏/工具栏控件，保留原尺寸并写明理由。

## 盘点清单

改动前顶栏/工具栏控件存在三套互不相干的高度与圆角：

| 控件 | 改动前 | 位置 |
| --- | --- | --- |
| 添加（主色）按钮 | 44 px 高 / 4 px 圆角 | `VaultPage.tsx` `addAction`，走 `AppButton` 默认 `size="page"` |
| 右上三点菜单 | 36 px 高 / 10 px 圆角 | `AppMenu.tsx`，`toolbarButtonSx` |
| 返回箭头 | 36 px 高 / 10 px 圆角 | `ui.tsx` `ToolButton`，`toolbarButtonSx` |
| 扩展锁按钮 | 36 px 高 / 10 px 圆角 | `AuthLayout.tsx` `ExtensionLock` |
| 主页搜索框 | 40 px 高 / 12 px 圆角 | `VaultPage.tsx` 本地 `SearchField` |
| 扩展搜索框 | 40 px 高 / 12 px 圆角 | `AuthLayout.tsx` 本地 `SearchField`（第二份实现） |
| 来源下拉「全部数据源」 | 44 px 高 / 4 px 圆角 | `SourceFilter.tsx`，`AppButton` 默认 `size="page"` |
| 布局切换分段控件 | 外框 36 px（28+2×4）/ 8 px，内钮 28 px / 6 px | `ui.tsx` `SegmentedControl` |

另外扫到的同类不一致（第一轮未改，本轮已收口，见「补扫轮」）：`McpPage.tsx` 自带一份分段控件（内钮 26 px、字面量底色）与 30 px 标签胶囊、`ExportControls.tsx` 第三个搜索框（38 px）、`EntePasskeyHandoff.tsx` 两个按钮内联覆盖成 32 px、`EnteBindingParts.tsx` 返回按钮（32 px / 10 px）。`VaultEntryForm.tsx` 同步目标行（40 px / 10 px）复核后判定为表单内密集行，保留。

同一行三个控件原本是 40 / 44 / 36 三种高度、12 / 4 / 8 三种圆角，这是 Roye 截图里最刺眼的一处。

## 令牌取值

全部定义在 `web/apps/auth/src/components/auth-layout-styles.ts`（该文件原本就是 `toolbarButtonSx` 的家，继续在此扩展，未新建平行系统）。

| 令牌 | 值 | 理由 |
| --- | --- | --- |
| `controlHeight` | `40` px | 手机触控不小于 40；正是搜索框原有高度，所以统一是让其他控件补内边距，而不是把搜索框压扁 |
| `controlRadiusPx` | `12` px | 搜索框原本就是 12 px，且是这一行最宽的控件，按它对齐可让整条控件带圆角平行；也与账号菜单 `accountMenuPaperSx` 一致，控件与其弹出的菜单切口相同 |
| `controlInset` | `4` px | 分段控件外框内边距，`40 - 4×2 = 32` 正好容纳 18 px 图标 |
| `controlInnerRadius` | `8` px | `controlRadiusPx - controlInset`，内外圆角同心 |
| `segmentWidth` | `32` px | `controlHeight - controlInset×2`，图标钮为正方形 |
| `controlGap` | `1`（8 px） | 同排控件统一一档间距 |
| `controlIconSize` | `18` px | 图标按钮内字形统一尺寸 |
| `controlPaddingX` | `1.5`（12 px） | 控件横向内边距统一一档 |

圆角与既有语言的关系：卡片/验证码卡片 20 px、标签 `codeCardRadius` 20 px 未动；控件 12 px 落在「比卡片紧、比按钮松」这一层，`AppButton` 的 `page`/`row` 两档仍是 4 px（表单内密集按钮），只有顶栏/工具栏新增的 `bar` 一档用 12 px。

## 改动文件

- `web/apps/auth/src/components/auth-layout-styles.ts`：新增令牌组；`toolbarButtonSx` 由 36/10 改为 `controlHeight`/`controlRadius`。
- `web/apps/auth/src/components/auth-workers/ui.tsx`：新增共用 `SearchField`（取代两处手写搜索框）；`ButtonSize` 增加 `bar` 一档（40 px / 12 px / 图标 18），`page`/`row` 数值不变；`SegmentedControl` 外框改用 `controlRadius` + `controlInset`，内钮 `controlInnerRadius`，图标钮宽度取 `segmentWidth`；`ToolButton` 图标尺寸取 `controlIconSize`。
- `web/apps/auth/src/components/auth-workers/VaultPage.tsx`：本地 `SearchField` 改为转调共用组件并传短占位；工具行间距取 `controlGap`；添加按钮加 `size="bar"`。
- `web/apps/auth/src/components/auth-workers/AppMenu.tsx`：图标尺寸取令牌；触发按钮增补 `title`，其余（三项菜单、顺序）未动。
- `web/apps/auth/src/components/auth-workers/SourceFilter.tsx`：触发按钮改 `size="bar"`；汇总项标签改用 `aw_source_all_short`（「全部」），单个数据源在窄屏取首个词，菜单内仍是全名。
- `web/apps/auth/src/components/AuthLayout.tsx`：扩展顶栏搜索框与锁按钮改用令牌，几何与主页一致。
- `web/apps/auth/src/i18n/{vault,zhCN,zhTW,enUS}.ts`：新增 `aw_source_all_short`（全部/全部/All）、`aw_vault_search_placeholder_short`（搜索/搜尋/Search）。

## 验证结果

- **两包 tsc**：`npx tsc --noEmit -p apps/auth/tsconfig.json` 零错误；`apps/worker` `npx tsc --noEmit` 零错误。（首轮 auth 曾报 `packages/wasm/*` 找不到模块，是 wasm 未构建所致，先跑 `build:prelogin-wasm` 与 `build:auth-wasm` 后消失。）
- **Auth Vitest**：`28` 个文件、`206` 项，`205` 通过，`1` 失败。
- **Worker Vitest**：`7` 个文件、`114` 项全部通过。
- **`ente-contacts`**：`14` 项全部通过。
- **extension-cache 基线既有失败**：失败项为 `tests/extension-cache.test.ts:135`，断言 `issuer` 期望 `updated`、实际 `saved`。复现方式：`git worktree add --detach /tmp/toolbar-baseline origin/feat/auth-workers-v0.1`（即未改动的集成支尖端 `ca8064cea3`），把本工作树的 `node_modules` 以符号链接接入后单跑 `npx vitest --run tests/extension-cache.test.ts`，同一文件同一断言同样失败（`1 failed | 8 passed`）。确认与本次改动无关。
- **生产构建**：`npm run build:auth` 通过，导出 37 个静态页面。（截图用的那份以 `NEXT_PUBLIC_VAULT_DEMO=1` 重新构建并另起本地静态服务，未连任何真实账号。）
- **prettier**：本次改动的 6 个源文件格式通过（`apps/auth/src/i18n/mcp.ts` 在改动前就未通过格式检查，属既有状态，未触碰）。
- **eslint**：仅对本 6 个文件跑，新增代码零错误；`VaultPage.tsx` 仍报 2 个错误（第 334、408 行），均为本次未触及的既有代码。全仓 lint 有大量既有失败（测试文件、未构建的 wasm 包），未作为门禁。

## 截图与实测尺寸

`toolbar-shots/` 共 16 张 PNG，覆盖 1280×900 与 390×844、深色与浅色，页面为主页（grid/large 两种布局）、设置、数据源，全部使用本地 demo 合成账号，验证码字段为占位符。

- `toolbar-shots/vault-1280-light.png` / `vault-1280-dark.png`
- `toolbar-shots/vault-390-light.png` / `vault-390-dark.png`
- `toolbar-shots/vault-large-1280-light.png` / `vault-large-1280-dark.png`
- `toolbar-shots/vault-large-390-light.png` / `vault-large-390-dark.png`
- `toolbar-shots/settings-1280-light.png` / `settings-1280-dark.png`
- `toolbar-shots/settings-390-light.png` / `settings-390-dark.png`
- `toolbar-shots/sources-1280-light.png` / `sources-1280-dark.png`
- `toolbar-shots/sources-390-light.png` / `sources-390-dark.png`
- 原始实测数据：`toolbar-shots/measure.json`，脚本 `toolbar-shots/measure.cjs`。

Chromium 实测（16 组屏幕/主题组合结果一致）：

| 控件 | 高 | 圆角 | 中心线 | 宽度（1280 / 390） |
| --- | --- | --- | --- | --- |
| 搜索框 | 40 px | 12 px | 与同排一致 | 902 / 188 px |
| 来源下拉 | 40 px | 12 px | 与同排一致 | 78 px（两档相同） |
| 分段控件外框 | 40 px | 12 px | 与同排一致 | 76 px |
| 分段控件内钮 | 32 px | 8 px | 与外框同心 | 32 px |
| 添加按钮 | 40 px | 12 px | 顶栏内一致 | 78 px |
| 三点菜单 | 40×40 px | 12 px | 顶栏内一致 | 40 px |
| 返回箭头 | 40×40 px | 12 px | 顶栏内一致 | 40 px |

- **同排中心线**：工具行四个控件 `centerY` 完全相等（1280 为 92，390 为 84）；顶栏添加与菜单 `centerY` 相等（1280 为 36，390 为 32）。
- **零横向溢出**：16 组 `documentElement.scrollWidth - clientWidth` 全部为 `0`。
- **文字不截断**：390 宽度下搜索占位实测为「搜索」、来源实测为「全部」，`scrollWidth == clientWidth`，`clipped: false`；1280 下占位为全文案「搜索发行方、账号或标签」，同样未截断。
- **深浅色一致**：控件底色层次同档（浅色搜索框 `#fff`、下拉 `#f5f5f5`、分段外框 `rgba(0,0,0,0.04)`；深色对应 `#212121`、`#2b2b2b`、`rgba(255,255,255,0.12)`），添加按钮保留主色 `rgb(150,16,214)`，仅高度圆角与同排一致。补扫轮把下拉改成与搜索框同一块底色后，这一行只剩「抬起的搜索框+下拉」与「凹下的分段」两层，见下节实测。
- **console**：16 组均无页面错误。

## 硬约束核对

- 功能逻辑零改动：只动了样式令牌、标签文案与 `size` 取值；同步/MCP/WebDAV 与数据层未触碰。
- 设置页白卡灰底图标三列布局未动（截图确认）。
- 右上菜单仍是回收站/设置/退出登录三项且顺序未变（测试 `ui-settings-screens.test.ts` 亦通过）。
- 主页标签圆角仍走 `codeCardRadius`（20 px），与验证码卡片一致，未改回。
- 沿用上游 Ente 的 `RowButton`/`focus-visible` 语言，只在其上收敛数值，未另起体系。

## 未做 / 风险

- **保留的控件（复核后判定不是顶栏/工具栏）**：`VaultEntryForm.tsx` 同步目标行（40 px / 10 px，仅当绑定了第二个 Ente 源才出现，属于验证码表单内的密集行，旁边是表单自己的 4 px 按钮）、`SourceIconPicker` 图块（66 px / 10 px，是图标选择器不是顶栏控件）。两者都在源码注释里写明了理由。
- **`McpPage` 的分段控件仍是本页自带实现**，不是转调共用 `SegmentedControl`：共用版用主题键 `fill.faint` 画空段、`background.paper` 画选中段，而这里要的是在本页来源卡片的底色上呈现，并带 `disabled` 态。补扫轮只把几何（外框 40/12、内钮 32/8、`controlInset` 内边距）对齐到同一组令牌，没有迁移组件。要彻底合并，需要先给共用版加一个「空段/选中段底色可覆盖」的入口。
- **`AuthLayout` 仍是第二套外壳**（扩展与 `/auth`），搜索框保留了自己的 Cmd/Ctrl-K 快捷键与清除按钮实现，只对齐了令牌；未合并成同一个组件以免动到快捷键行为。
- **短标签取舍**：汇总项一律显示「全部」而不是仅在窄屏缩短，因为 390 下按钮仅有 78 px，任何全名都会截断。菜单内仍是全名，`aria-label` 与 `title` 也仍是全文案，读屏不受影响。
- 生产构建所需的 wasm 与 `apps/worker` 依赖已在本地构建/安装，`rust/target` 与 Playwright 自下载浏览器均未保留（磁盘仅余约 0.8 GB），复验时需重建。
- 未合并集成支、未打 deploy 标签、未部署，按简报交由协调员独立复验。

## 补扫轮

上一轮「未做」里的同类控件本轮收口。原则不变：只改视觉几何与底色层次，功能逻辑、授权、同步/MCP/WebDAV 逻辑零改动。

### 改动文件（补扫轮）

- `web/apps/auth/src/components/auth-workers/EnteBindingParts.tsx`：`EnteBindingNotice` 行上的返回按钮由手写 `FocusVisibleButton`（32 px / 10 px、14 px 图标、字面量透明底色）改为 `AppButton size="bar"`（40 px / 12 px、18 px 图标、40 px 最小点击区）。
- `web/apps/auth/src/components/auth-workers/McpPage.tsx`：`SourceModeChoice` 分段控件外框改 `controlInset` 内边距 + `controlRadius`（12 px），内钮改 `controlHeight - controlInset*2`（32 px）+ `controlInnerRadius`（8 px）；`TagToggle` 标签胶囊高度由 30 px 改为与内钮同为 32 px（形状仍是胶囊 999 px，与分段同排时上下边对齐）。
- `web/apps/auth/src/components/auth-workers/ExportControls.tsx`：`EntrySelectionList` 的搜索框由自带 `TextField`（`minHeight: 38`、`fill.faint` 底色、字号 `mini`）改为共用 `SearchField`（40 px / 12 px、同档底色与图标尺寸）；删掉随之无用的 `searchFieldSx` 与 `Search01Icon` 引用。
- `web/apps/auth/src/components/auth-workers/SourceFilter.tsx`：触发按钮补上与搜索框同一档的底色与 1 px 边框（`islandSurfaceLight` / `controlDark`）。改动前它坐在 `AppButton` 的 `secondary.main` 上：深色是一块浅灰填充，浅色下底色比页面还浅，屏幕上就只剩文字，所以 `vault-1280-light` 里「全部」下拉看着像没有底色。现在搜索框与下拉是同一层「抬起」表面，分段控件是唯一「凹下」的一层。
- `web/apps/auth/src/components/auth-workers/EntePasskeyHandoff.tsx`：底部两个内联覆盖成 `height: 32` 的按钮改 `size="bar"`（40 px / 12 px），`px: 1` 的紧致横向内边距保留（390 下要放下两个按钮）。
- `web/apps/auth/src/components/auth-workers/VaultEntryForm.tsx`：不动尺寸，只在 `SyncTargetsField` 注释里写明为什么保留 40/10。
- `web/apps/auth/src/components/auth-workers/ui.tsx`：两处共用层的修正，见下。

### 补扫轮发现的两个共用层缺陷

1. **`AppButton` 不认主题回调形式的 `sx`。** 它把调用方的 `sx` 直接展开进自己的样式对象，传函数时被序列化成空，于是下拉的底色/边框整段丢失（实测仍是 `secondary.main` 的 `rgb(245,245,245)`、边框 0 px）。改成先判类型再套用，这也让 `Style` 类型可以接受 `(theme) => …`。
2. **`SearchField` 用固定 `height` 在非行内上下文会被压扁。** 导出页单独放一个搜索框时实测只有 31.125 px（`flex: 1` 在块级父容器里不成立，盒子退化成输入框的行高）。改为 `minHeight: controlHeight`，主页工具行里因为父容器是行向 flex，实测仍是 40 px。

### 补扫轮验证

- **两包 tsc**：`npx tsc --noEmit -p apps/auth/tsconfig.json` 零错误；`apps/worker` `npx tsc --noEmit` 零错误。
- **Auth Vitest**：`28` 个文件、`206` 项，`205` 通过，`1` 失败——同一项 `tests/extension-cache.test.ts:135`。本轮单跑该文件仍是 `1 failed | 8 passed`，断言与上一轮记录的基线完全一致（`issuer` 期望 `updated` 实际 `saved`），复现方式同上节，与本次改动无关。
- **Worker Vitest**：`7` 个文件、`114` 项全部通过。
- **生产构建**：不带 demo 标志跑 `npm run build:auth`，`✓ Compiled successfully`，37 个静态页面导出完成。截图用的那份以 `NEXT_PUBLIC_VAULT_DEMO=1` 另建并另起本地静态服务，未连任何真实账号，导出的 `out/` 已删。
- **prettier**：本轮改动的 7 个文件里，`ui.tsx`、`SourceFilter.tsx`、`EnteBindingParts.tsx`、`VaultEntryForm.tsx` 格式通过；`McpPage.tsx`、`ExportControls.tsx`、`EntePasskeyHandoff.tsx` 在改动前就不通过（先把它们 stash 回 HEAD 单跑 `prettier --check` 复现过），属既有状态，未整文件重排以免把无关行卷进 diff。

### 补扫轮截图与实测

新增 20 张 PNG（1280×900 与 390×844 × 深浅色 × 5 个场景），原始数据 `toolbar-shots/measure-round2.json`，脚本 `toolbar-shots/measure-round2.cjs`。

- `toolbar-shots/mcp-{1280,390}-{light,dark}.png`：MCP 凭据新建表单（三段模式 + 标签胶囊）
- `toolbar-shots/export-{1280,390}-{light,dark}.png`：「选择验证码」范围下的条目搜索框
- `toolbar-shots/ente-binding-{1280,390}-{light,dark}.png`：数据源绑定页返回按钮
- `toolbar-shots/vault-{1280,390}-{light,dark}.png`：主页工具行（已按新底色重截，覆盖上一轮同名文件）
- `toolbar-shots/vault-source-menu-{1280,390}-{light,dark}.png`：主页来源下拉展开

Chromium 实测（每组屏幕/主题结果一致）：

| 控件 | 高 | 圆角 | 宽度 | 备注 |
| --- | --- | --- | --- | --- |
| MCP 模式分段外框 | 40 px | 12 px | 162 px | 每页 3 组，数值相同 |
| MCP 模式分段内钮 | 32 px | 8 px | 44 / 58 px | 内外圆角同心 |
| MCP 标签胶囊 | 32 px | 999 px（胶囊） | 随标签 | 与内钮同高 |
| 导出条目搜索框 | 40 px | 12 px | 满宽 | 占位「Search codes」未截断 |
| 绑定页返回按钮 | 40 px | 12 px | 84 px | 图标与文案都在 40 px 内 |
| 主页搜索框 | 40 px | 12 px | 902 / 188 px | 与上一轮一致 |
| 主页来源下拉 | 40 px | 12 px | 78 px | 底色改为与搜索框同档 |

- **底色层次**：浅色搜索框与下拉同为 `rgb(255,255,255)`，深色同为 `rgb(33,33,33)`，`sameSurface` 在 8 组里全部为 `true`；分段外框仍是 `rgba(0,0,0,0.04)` / `rgba(255,255,255,0.12)`。下拉的 1 px 边框在高亮/聚焦时才上色，静止时与搜索框一致。
- **同排中心线**：主页工具行三个控件 `centerY` 仍完全相等（1280 为 92，390 为 84）。
- **零横向溢出**：20 组 `documentElement.scrollWidth - clientWidth` 全部为 `0`。
- **文字不截断**：来源下拉 390 下仍是「全部」，`scrollWidth == clientWidth`；导出搜索占位 `clipped: false`。
- **console**：20 组均无页面错误。

### 硬约束核对（补扫轮）

- 功能逻辑零改动：MCP 的授权开关、grant 结构、`disabled` 判定、导出选择集合、passkey 轮询与反馈都只跟着样式走，没有改一行逻辑与文案。
- 设置页图标、右上三项菜单、标签 20 px 均未触碰。
- 未登录真实账号，全部为合成 demo 数据；MCP 与导出页面用的是仓库自带的 `mcp-settings-demo` / `export-demo` 夹具。
- 未合并、未打标签、未部署。

## 卡片来源图标（第三轮）

Roye 02:37 拍板：验证码卡片上的来源图标（如 Ente 紫色 `e`）默认不显示，来源只在顶部来源筛选、条目三点菜单/编辑、多来源冲突时露面。原则同前两轮：只动卡片的渲染条件，数据、去重、同步/MCP/WebDAV 逻辑零改动。

### 盘点：卡片上的来源图标只有一处

- `VaultCodeCard.tsx` 的 `SourceMarks` 是卡片上唯一的来源图标渲染处。`IssuerIcon` 是发行方品牌图标（GitHub/Google 等），不是来源图标，未动。
- 网格卡与大卡片是同一个 `VaultCodeCard`，只由 `layout`（`grid` / `large`）换度量；两种布局共用这一处判断，所以一处改动两边同时生效。列表页没有来源图标，回收站 `TrashList` 也没有。
- 多来源冲突的现有判定在 `entry-grouping.ts`：`groupEntriesForDisplay` 按 `displayIdentity`（发行方 + 账号 + 密钥 + OTP 参数）合并，合并后的组带 `sourceIds`（去重后的来源列表）与 `entries.length`（合并进来的存储行数）。卡片拿到的就是 `sourceIds` 和 `sharedCount` 这两个既有值，本轮没有新增任何判定维度。

### 改动

- `web/apps/auth/src/components/auth-workers/entry-grouping.ts`：新增 `showsSourceMarks(sourceIds, sharedCount)`，与去重逻辑同处一文件，读的就是上面那两个既有值——`sourceIds.length > 1 || sharedCount > 1`。
- `web/apps/auth/src/components/auth-workers/VaultCodeCard.tsx`：`sourceMarks` 由无条件渲染改为 `showsSourceMarks(...) ? <SourceMarks …/> : null`。`null` 而不是空 `Box`，标题行不留占位、自然收拢。`SourceMarks` 本身（两个标记叠压、`来自 N 个数据源` 的可访问标签、「两个来源同一码」）一行未改。
- `web/apps/auth/tests/entry-grouping.test.ts`：新增一项，锁住「单来源不画、两来源画、同源多行仍画」三种情形。

判定放在 `entry-grouping.ts` 而不是卡片里，是为了能在测试里直接断言，也因为它描述的是「分组结果要不要标出来源」，与去重规则属于同一个概念。`SourceMarks` 在 `sourceIds.length > 1` 时把一个标记标为 `masked`（当前筛选里只看得到其中一份拷贝），这条也保留，仍然只在多来源时成立。

### 第三轮验证

- **两包 tsc**：`npx tsc --noEmit -p apps/auth/tsconfig.json` 零错误；`apps/worker` `npx tsc --noEmit` 零错误。
- **Auth Vitest**：`28` 个文件、`207` 项，`206` 通过，`1` 失败——仍是既有的 `tests/extension-cache.test.ts:135`（`issuer` 期望 `updated` 实际 `saved`），基线与前两轮的复现记录一致，本轮未触碰该文件。新增的一项为 `tests/entry-grouping.test.ts`「only a conflict card draws source marks」，通过；`entry-grouping` 与 `vault-dedupe` 两个文件单跑 `14 passed`。
- **Worker Vitest**：`7` 个文件、`114` 项全部通过。
- **生产构建**：不带 demo 标志跑 `npm run build:auth`，`✓ Compiled successfully`，37 个静态页面导出完成。截图用的那份以 `NEXT_PUBLIC_VAULT_DEMO=1` 另建并另起本地静态服务，未连任何真实账号，导出的 `out/` 已删。
- **prettier**：新增的测试改动格式通过。`VaultCodeCard.tsx` 与 `entry-grouping.ts` 在改动前就不通过（已 stash 回 HEAD 复现），未整文件重排以免把无关行卷进 diff。
- **eslint**：三个文件的唯一报错是 `VaultCodeCard.tsx` 里那个既有的多余模板字符串（HEAD 上第 387 行，现第 394 行，同样是 stash 回 HEAD 复现过），本轮新增代码零错误。

### 第三轮截图与实测

新增 12 张 PNG（1280×900 与 390×844 × 深浅色 × 3 个场景），原始数据 `toolbar-shots/measure-round3.json`，脚本 `toolbar-shots/measure-round3.cjs`。全部使用仓库自带的 `vault-demo` 合成账号，验证码为占位符。

- `toolbar-shots/vault-nosource-{1280,390}-{light,dark}.png`：主页网格布局全页
- `toolbar-shots/vault-large-nosource-{1280,390}-{light,dark}.png`：主页大卡片布局全页
- `toolbar-shots/vault-edit-nosource-{1280,390}-{light,dark}.png`：单来源条目的编辑表单（来源仍完整显示）

「不显示」这件事截图只能间接证明，所以脚本直接读 DOM，12 组结果完全一致：

| 检查项 | 实测 |
| --- | --- |
| 卡片总数 | 18（每页） |
| 无来源图标的卡片 | 17 |
| 有来源图标的卡片 | 1，即 GitHub 那条两来源同一码 |
| 冲突卡片的标记 | 2 个，各 20 px，`aria-label` 为「来自 2 个数据源」 |
| 冲突卡片的并列标签 | 「两个来源同一码」，保留 |
| 单来源卡片标题行到下一项的间距 | 6 px（`gap: 0.75`），没有空出来的标记位 |
| 标题被截断的卡片 | 0 |
| 顶部来源筛选 | 仍是「全部」，未动 |
| 条目三点菜单 | 仍是「编辑 / 置顶（取消置顶）/ 删除」三项，未动 |
| 编辑表单 | 仍列出同步来源 `demo.user@example.com`，未动 |
| 横向溢出 | 12 组 `scrollWidth - clientWidth` 全为 `0` |
| console | 12 组均无页面错误 |

- **深浅色一致**：冲突标记的 2 px 描边环跟随卡片底色（浅色 `#f4f4f4`、深色 `#212121`），两套主题下两个标记都分得开，没有并成一团。
- **两档宽度一致**：1280 与 390 下网格卡与大卡片都是 17 张干净、1 张带标记，说明窄屏不会因为空间紧张而把标记挤掉或换成别的表示。

### 硬约束核对（第三轮）

- 去重与冲突逻辑不变：`displayIdentity`、`preferPrimary`、`sourceIds` 的生成都未改，只读它们的结果。
- 顶部来源筛选、条目三点菜单、编辑/同步目标行里的来源展示全部保留（截图与 DOM 实测）。
- 设置页图标、右上三项菜单、标签 20 px、顶栏令牌 40/12 均未触碰。
- 未登录真实账号，全部为合成 demo 数据；未合并、未打标签、未部署。

### 已知取舍

- 同源多行合并（`sharedCount > 1` 但只有一个来源）仍画标记。这种情况下两条存储行无法靠来源区分，标记与「两个来源同一码」的标签是唯一提示，按简报「需区分时露面」保留。`vault-demo` 里没有这种数据，所以截图只覆盖了两来源冲突那一类。
- 卡片不再显示来源后，想确认某条码来自哪个源，要去看顶部筛选或条目编辑表单；两者都在，且编辑表单是单条级别的准确来源。
