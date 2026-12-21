# REPORT-HOME-ROUTING: 扁平首页路由

分支 `feat/auth-workers-v0.1`。本文件记录这条线的四轮界面成果、它们与远端引擎线的合并方式，以及部署验证结果。

## 一、本线四轮成果（合并中保留的部分）

| 轮次 | 提交 | 内容 |
| --- | --- | --- |
| 一 | `884f8f5` | `/vault` 成为首页，`/` 在渲染前重定向；每个屏有自己的路径；返回目标集中在 `navigation.ts` |
| 二 | `a132cbd` | 一条验证码一张卡；同步目标；扁平菜单取代「设置 → 退出」两层 |
| 三 | `6390427` | 界面偏好存进保险库（`vault:meta.settings`，密文 + revision），不再只留在浏览器 |
| 四 | `9d935dd` | 真实 logo 与 squircle 圆角、onme 全小写品牌字、issuer 图标、状态气泡、行高统一、条目去重 |

这些成果在合并后的形态：

- 首页仍是 `/vault`，头部只有一个 `AppMenu`。数据源、导出、关于、退出，以及本屏自己的分区（验证码 / 回收站 / 同步）都在这一层，没有二级设置页。
- 验证码列表按 `entry-grouping.ts` 的 `displayIdentity` 合并同一组码，卡片同时显示多个来源图标；编辑与删除仍只作用于一条存储记录。
- 数据源页一行一源，行高固定 72，logo 走 `source-icons.ts` 里打包的图，改名进保险库（`updateVaultMeta` / `saveUiSettings`）。
- onme 品牌字在 `BrandWordmark` 里字号与字距独立于图标，图标走 squircle（`icon-shape.ts`）。

## 二、合并的远端内容

远端 `af1d1da`（19 个提交）带来的能力，全部保留：

- **Ente 连接修复**：官方 API 地址固定、`X-Auth-Token` 与客户端标识头、CORS 与失败分类（HTTP / 网络 / 解密 / 无效响应 / 保险库），以及 `sync/failure.ts`、`sync/pull.ts`。
- **Passkey**：登录第二因子走官方轮询交接（`ente-passkey-handoff.ts`、`EntePasskeyHandoff.tsx`）。
- **保险库解锁 / PIN / 锁定策略**：`resumeUnlocked`、`unlockWithPin`、`setPin`、`removePin`、`changePassword`、`unlock-policy.ts`，KV 侧 `vault-security.ts` 与 `/vault/lock-policy`、`/vault/pin`、`/vault/unlock`、`/vault/security` 路由。
- **数据源模式与同步引擎**：`sync/engine.ts`、`sync/diff.ts`、`dedupe.ts`、`destinations.ts`、会话保存箱与恢复流程。

## 三、冲突怎么解的

规则：同一功能有两种实现时以远端引擎为准，界面与本线文案为准。19 个冲突文件，服务层 3 个、界面 11 个、i18n 1 个、测试 2 个、Worker 1 个、页面 1 个。

### 数据模型合并成一份记录

两条线各有一套「这条码写到哪些源」的字段，合并后同一条记录同时理解两种标记：

| 标记 | 来源 | 含义 |
| --- | --- | --- |
| `syncTargetSourceIds` / `syncTargetSourceId` | 本线 | 条目要写入的 Ente 源，可多选；`retiredEnteLinks` 记录被移除的远端映射 |
| `mirroredFromEntryId` / `mirroredFromSourceId` | 本线 | 由镜像生成的副本，`mirrorSourceIntoVault` 维护 |
| `syncSourceEntry` / `syncDestinationIds` | 远端 | 同一条目在其它 KV 分区里的副本 |
| `syncCopyOf` / `displayOnly` | 共用 | 副本与只读条目的标记 |

`editEntry` 一个钩子跑两条 fan-out：`syncDestinationIds` 变了走远端 `reconcileCopies`，`syncTargetSourceIds` 变了走本线 `reconcileEnteTargets`。谁变了跑谁，都没变都不跑。

### 服务层

- `vault-session.ts`：以远端 1541 行为底，恢复本线的 settings 块（`getSettings` / `refreshSettings` / `saveSettings`）、`mirrorSourceIntoVault`、`fingerprintFields`、`setSyncTargets`、`targetList` / `assertTargets`、`setSyncTargetSourceId`。`addEntry` 保留本线签名（第二个参数是目标列表），内部同时写 `syncTargetSourceIds` 与远端 `syncDestinationIds`。`updateEntry` 保留远端第三个可选目标参数，交给 `applyDestinations`。`UnlockedVault` 同时持有 `liveEntries`（远端）与 `settings` / `settingsWrites`（本线），`mount()` 在发布前读一次偏好。
- `ui-session.ts`：以远端为底（`prepareVault` 返回 `masterOnly` / `pinAvailable`、`unlockWithPinCode`、锁原因导出），加上本线的 `getUiSettings` / `saveUiSettings` / `refreshUiSettings` / `getVaultStatus` 与 `mirrorSourceIntoVault` / `setProviderMode` 再导出；`updateVaultMeta` 仍只提交名称一个字段。
- `types.ts`：删掉重复的 `mode` 字段与 `EnteSourceMode`。远端叫 `backup`、本线叫 `mirror`，描述的是同一条策略，统一为 `SourceMode`（`display` | `mirror`，缺省视为 `mirror`），`sourceModeOf` 是唯一读者。远端写下的记录因此行为不变。
- `ente-session-storage.ts`：补回 `readLocalEnteBox` / `writeLocalEnteBox` / `clearLocalEnteBoxes`，`logoutAdmin` 在退出时清掉本机会话箱。
- `bind-account.ts`：绑定时记的模式类型改为 `SourceMode`。
- `worker/src/vault.ts`：路由表同时允许 `/vault/settings`（GET/PUT，本线）与 `lock-policy`、`pin`、`unlock`、`security`（远端）。`/vault/sources` 请求体先收窄成 `Record<string, unknown>` 再读字段，类型检查通过；接受的模式值仍是 `display` / `mirror`。

### 界面

- `VaultPage.tsx`：本线的工具栏 + 扁平菜单 + 去重卡片 + `AccountMixin` 结构保留，加上远端的 `pinAvailable` / `masterOnly` 状态、`prepareVault` 的锁信息、hidden-tab 锁定规则（`applyLockPolicy` → `whyLocked` → `pinAvailableNow`）以及菜单里的「立刻锁定」（`lockForReason("manual")`）。锁定屏拿到 PIN 能力。
- `DataSourcesPage.tsx`：本线一行一源、logo、`SourceModeSelect`、模式切换即镜像；远端 `VaultSyncControls`（会话恢复、会话同步开关、同步计数、解绑、冲突选择）作为页面里一张独立卡片挂在绑定按钮上方。外层壳仍用 `backTargetFor("/data-sources")`。
- `SourceModeControl.tsx`：远端组件改写到本线 API——`setProviderMode` 是唯一写入路径，文案用本线 `aw_datasource_mode_*`。「切回只展示会删掉 KV 备份吗」那段二次确认随远端 `countSourceBackups` / `setSourceMode` 一起删掉：本线策略是模式切换不删数据。
- `VaultSyncControls.tsx`：以远端为底，`EnteSourceMode` → `SourceMode`，保留本线的来源自定义图标（`getUiSettings().sourceIcons`）。远端那一版在这里编辑 note，本线第四轮已把数据源 note 取消，因此只保留改名。
- `VaultEntryForm.tsx`：本线 `SyncTargetsField` 多选；远端顶层 `destinations` / `blocked` 计算与 `Tooltip` 导入删除（字段组件自己读 `getProviders()`）。
- `VaultCodeCard.tsx`：标题前的 mark 用本线 `IssuerIcon`（issuer 图标），来源标记继续由下方 `SourceMarks` 的 `sharedCount` / `masked` 渲染；合并时留下的重复 props 与重复 `SourceMarks` 定义已清理。
- `primitives.tsx`：`AppMenu` 同时接受本线 `extra`（各屏自己的分区）与远端 `onLock`。
- `SettingsPage.tsx`：本线壳与返回目标，内容顶部是远端三块安全设置（锁定策略、PIN、改密码）。
- `DataSourceIdentity.tsx`：Ente 标记用本线随包发布的官方 `ente-auth-default.png`，不用远端指回的 `ente-auth-ducky.svg`（后者已不在 `public/` 下，继续引用会破图）。
- `export-demo.tsx`：保留远端 `LocaleHint` 并真的渲染，截图脚本传 `?locale=` 才生效。
- `api.ts`：`logoutAdmin` 用远端顺序（先 `endSession` + 清本机会话箱，再请求，最后再 `endSession`）。

### i18n

`vault.ts` 三语（en-US / zh-CN / zh-TW）按 key 合并：同 key 冲突取本线文案（品牌、模式、绑定措辞），远端独有的 key 保留（`aw_vault_unbind_confirm`、`aw_vault_unbind_done`、`aw_vault_pull_counts` 等）。只被已删组件使用的字符串（`aw_source_mode_*` 整套、`aw_vault_sync_destinations*` 四条）删除，避免留下无人读的翻译。zh-TW 合并时丢了一行 `aw_datasource_edit_local_only`，`tsc` 报出来已补回。

## 四、验证

```
web/apps/auth  npx tsc -p tsconfig.json --noEmit      → 0 error
web/apps/worker npx tsc --noEmit                       → 0 error
web/apps/worker npx vitest --run                       → 3 files, 57 tests 全通过
web/apps/auth   npx vitest --run                       → 22 files, 149 tests，148 通过
```

唯一未通过的是 `tests/extension-cache.test.ts` 里 "shows saved codes before the diff resolves…"。它在合并基 `6bf2500` 上同样失败（本次未改动 `src/services/extension-cache.ts`，该文件在两条线上都没有变化），属于既有失败，不是这次合并引入的。其余 21 个文件全部通过：`vault-unlock-pin` 16 项、`ui-settings` 4 项、`vault-sync`、`vault-dedupe`、`data-source-ui`、`i18n-parity`、`navigation`、`ente-*` 等。

合并过程中改到的测试只有 fixtures 与桩：

- `tests/fixtures/vault-worker.ts` 增加 `/settings` 路由（与 `apps/worker/src/vault.ts` 一致：不透明密文盒 + revision 冲突），路径解析改为从绝对 URL 的 API 前缀之后取（`String(input)` 对 `URL` 对象给的是绝对地址，原来的 `replace` 只是碰巧成立），根读取不再要求 `method === "GET"`（客户端不传 method）。
- `tests/ui-settings.test.ts` 每个用例重新桩 `window` / `document`：解锁现在会装 idle-lock 监听，而 `afterEach` 会 `unstubAllGlobals`。

没有动生产数据：所有验证都跑在合成夹具上，没有使用真实凭据，也没有对生产 KV 发起写请求。

## 五、部署

- 合并提交 `39f40b8`（`Merge remote af1d1da into feat/auth-workers-v0.1`），已推送到 `origin/feat/auth-workers-v0.1`（SSH 用 `~/.ssh/subpanel-deploy`）。
- **标签用了 `deploy-20261222-11`，不是要求的 `deploy-20261222-7`。** 远端已有 `deploy-20261222-7`（指向 `e2b962f`，对应 2026-12-21T18:48Z 那次 run `50873218407`），编号也已推进到 `deploy-20261222-10`；覆盖它是改写已发布的标签和它的部署历史，所以取了下一个空号，并在标签说明里写明这次改名。本地误建的 `deploy-20261222-7` 已删除，远端未受影响。
- 部署 run：<https://github.com/chuyiyue/AuthWorkers/actions/runs/50881311209>，`deploy-20261222-11`，**success**（2m5s）。步骤：secrets 检查 → 依赖 → `build:auth` → 静态产物校验 → Worker typecheck + test → `deploy.mjs`。
- 部署后生产 `/api/v1/health` 返回 HTTP 200，`{"status":"ok","service":"auth-workers","version":"0.1.0"}`。

## 六、留给下一轮

- `extension-cache` 那条用例的既有失败需要单独修，与这次合并无关。
- 数据源模式在记录里有两个历史写法：远端写的 `backup`、本线写的 `mirror`。当前 `sourceModeOf` 只认 `display`，其余一律当镜像，所以行为一致；但 `VaultEntryForm` 的 `applyDestinations` 会读 `sourceModeOf`，如果将来要区分 `backup` 与 `mirror` 的语义，得先迁移这些记录。
- `syncDestinationIds` 与 `syncTargetSourceIds` 并存意味着一次保存可能扇出到两种副本。目前两者互不干扰，但如果 UI 将来同时暴露两种目标，需要一条排他规则。
