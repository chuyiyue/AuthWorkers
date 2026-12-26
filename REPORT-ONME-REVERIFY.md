# onme 复验（MCP audit/last-used + 数据健康 dry-run）

分支 `task/onme-mcp-reverify`，基线 `ca9f058240`（= `deploy-20261223-11`）。
没有登录真实账号，没有读、写生产 KV，没有碰 Ente 真实账号，没有执行任何
重复项清理或删除，报告不含令牌、验证码或 secret。

## 结论先行

- MCP audit/last-used 修复在代码层成立，回归测试补强后 worker 全量
  130/130 通过。复验中发现并修复一个真 bug：`tools/call` 的
  `arguments: null` 以前被 `?? {}` 吞成空对象，`list_sources` 这类
  无参工具会照常成功、审计记成 `ok`，而不是 `denied/invalid_params`。
  现在只有缺省（`undefined`）才当空对象，`null`/数组都按非法参数拒绝并记审计。
- 数据健康检查路径确认只读：对 Ente 只有 GET（取 authenticator key 与
  entity diff 分页，`fetch` 不带 method），不写 KV、不触发同步、不写同步历史，
  报告不含 secret。计数逻辑补了精确断言测试。
- 生产页面上的实际生效（设置→MCP 的访问记录与 last-used 徽标）和真实重复项
  精确计数，无登录态验证不了，见下文 Roye 的两个确切动作。本报告不编造数字。

## MCP audit/last-used 逐条复验

对照 `REPORT-MCP-AUDIT.md` 的宣称，在当前尖端逐条核：

| 宣称 | 复验结果 |
| --- | --- |
| `readAudit` 用 `list.call(kv, ...)`，不再拆方法抛 `Illegal invocation` | 成立。`mcp-store.ts` 读取带 `this`，已有 `this` 绑定回归测试 |
| `tools/call` 四工具成功/拒绝都记审计并更新 lastUsed | 成立。本轮补：审计写失败时四工具全部拒绝且不返回结果（原先只测 `get_code`） |
| 握手（initialize/ping/tools/list/通知）不记审计、不更新 lastUsed | 成立。本轮补 `notifications/initialized` 一例 |
| lastUsed 独立键 `mcp:last-used:{id}`，展示取 max，删除凭据清键，并发授权不被覆盖 | 成立。本轮补：批量 `get` 抛错时逐键回退、GET 与 PUT 响应都合并 max |
| 审计新键倒序、旧键 `mcp:audit:{毫秒}` 补页、limit 截断、90 天 TTL | 成立。本轮补：新旧混读只补剩余名额且取最新旧事件；TTL 断言改写死 90 天数值，不再引用常量自证 |
| 审计不含 secret/验证码/令牌，未知工具不记调用方传入的名字 | 成立。本轮补：未知工具、非法参数（`null`/数组）的审计形态写死断言，且不记录调用方输入 |
| `arguments: null` 应拒绝 | **不成立，已修复**（见结论先行）。`web/apps/worker/src/mcp.ts` 一行 |

生产只读探针（2026-12-26 20:11 SGT，GET，无凭据）：`GET /` 200；
`GET /api/v1/health` 200，`status: ok`，`service: auth-workers`，
`version: 0.1.0`；`GET /mcp` 405（MCP accepts POST only）。
没有打 POST /mcp 探针：无令牌/坏令牌请求也会往生产 KV 写一条审计，
本线不写生产。所以「端点活着」能确认，「访问记录页面实际显示」不能。

## 数据健康 dry-run 复验

- 只读性：`dryRunDataHealth`（vault-session.ts）只取已打开保险库的存储行，
  经 `readHealth`（ente-sessions.ts）解密绑定后走 `readEnteAccount`
  （ente-read.ts）：GET authenticator key + GET entity diff 分页
  （remote.ts 的 `requestAuthenticator` 不设 method，即 GET），
  无 KV 写、无同步触发、无历史记录写入。下载 JSON 是本地 Blob。
- 计数口径：KV total 含回收站/副本/历史行，trashed 单列，duplicates 是
  重复组数，extra 是各组行数减一之和；Ente 按账号独立分组，total 含
  回收站行与无法解码实体、不含已永久删除 tombstone，解码失败时状态为
  partial 并报 unreadable 数；交叉表四类（KV 多对一 / Ente 多对一 /
  两边都多 / 一一对应）按账号分别算。
- 本轮补的精确计数测试（合成夹具）：unbound/expired 来源原样上报；
  partial 来源 unreadable=1、total=3、trashed=1、duplicates=1、extra=1、
  交叉表 bothMany=1；Ente 组内缺创建时间整组 review；KV 行持有
  retired Ente link 时 review 且 referenced；报告 JSON 不含 secret。
  原有测试已覆盖 KV 分组保留顺序、被引用行保护、三账号交叉表与 error 来源。
- 口径纠正：211/152 指 211 条 KV 存储行、其中 152 条在回收站
  （见 `REPORT-DATA-HEALTH-DRYRUN.md`），不是「211 可用 + 152 回收站」。

## 真实计数与清理方法（等 Roye 确认，本线不执行）

真实精确计数只能由 Roye 在自己登录态生成：打开 onme「数据源」页，
滑到底部「数据健康 → 检查」，把汇总截图或下载的 JSON 发回来。
在此之前任何「重复多少条」的数字都是猜的。

拿到清单后建议的清理方法（逐项等确认后才动手）：

1. 动手前先导出一份备份（导出/备份页），确认备份文件能打开。
2. KV 重复组按报告建议：保留组内第一行（已有 Ente 映射优先、更新较晚、
   非回收站、创建较早），candidate 行先移回收站，不永久删除。
3. Ente 重复组保留创建时间最早的实体，其余先移 Ente 回收站。
4. review 行（被副本引用、持有 retired link、缺创建时间）逐行人工看，
   不批量处理。
5. 每清完一类重跑「检查」核对计数变化；回收站里的行保留观察期，
   永久删除另行确认。

## Roye 的两个确切动作

1. MCP 实际生效：在 OpenMos 里刷新一次 onme 代码列表（触发一次真实
   tools/call），然后看 onme 设置→MCP：访问记录应出现这次调用，
   凭据卡 last-used 应更新为这次时间。旧的 2026-12-23 20:42 调用若还在
   KV 里会一并显示，last-used 无法回填那次时间。
2. 重复项真实计数：数据源页底部「数据健康 → 检查」，截图或下载 JSON 发回。

## 测试

| 检查 | 结果 |
| --- | --- |
| worker `tsc --noEmit` | 退出码 0 |
| worker `vitest --run` | 7 个文件，130 通过（mcp.test.ts 51 条） |
| auth 相关三文件（data-health / ente-readonly / mcp-card） | 3 个文件，8 通过 |
| auth 全量 vitest | 本机依赖垫片下 142 通过 / 22 失败（11 个文件），含既知的 extension-cache 一条；垫片缺完整工作区依赖，该结果不可与 CI 全量安装相比，不作为通过宣称 |
| auth `tsc` | 垫片缺 react/next 等依赖，跑不了；以部署 workflow 的 build:auth 为准 |

## 改动文件

- `web/apps/worker/src/mcp.ts`：`arguments: null` 不再吞成空对象。
- `web/apps/worker/tests/mcp.test.ts`：审计写失败四工具、未知工具/非法参数
  审计形态、lastUsed max 合并与批量读回退、新旧审计键混读、通知不审计、
  TTL 写死数值。
- `web/apps/auth/tests/data-health.test.ts`：unbound/expired/partial 精确计数、
  缺创建时间整组 review、retired link 保护。
- 本报告。
