# MCP 访问记录缺失

分支 `feat/mcp-audit`，基于集成尖端 `d82ed2c`（Merge MCP settings alignment and delete dialog）。只改了审计与 lastUsed 链路。授权模型、设置页布局和文案没有动。没有登录真实账号，没有读、写生产 KV，没有复述任何令牌或验证码。

## 根因

两件事叠在一起，都能在改前源码里指出来。用合成凭据直调真实 `POST /mcp` handler 和内存 KV 夹具复现；内存夹具的 `list` 是普通闭包，所以原先的测试看不出线上的读取失败。

### 访问记录写了，页面读成空

工具调用走 `succeed` / `refuse`，`list_sources`、`list_tags`、`list_entries`、`get_code` 成功和拒绝都会 `appendAudit`。审计写失败会在返回结果之前改成拒绝，验证码不会先出去。OpenMos 能拉到 59 条，和 `list_entries` 写审计成功、然后正常返回是一致的。

改前 `readAudit` 是：

```ts
const list = kv.list;
const page = await list({ prefix: MCP_AUDIT_PREFIX, cursor });
```

`list` 从命名空间上拆下来再调用。生产 workerd 上 `KVNamespace` 的方法必须带着 `this`，拆开调用抛 `Illegal invocation`。`readAudit` 把这个异常吞掉，返回 `[]`。管理接口照样 200，前端 `data.audit.length` 为空，设置页显示「还没有访问记录」。

内存夹具的 `list` 不依赖 `this`，旧测试一直是绿的。

改前读取还会把 `mcp:audit:` 前缀整段翻完，再在内存里按键名倒序截断。键是 `mcp:audit:{毫秒}:{后缀}`，字典序是旧的在前，所以这一步是全量扫描。

### 「未使用」只在握手时更新，而且会改写整条凭据

改前 `touch()` 只在 `initialize` 和 `tools/list` 里调用。它用 `updateCredential` 读出整个 `mcp:credentials` 数组，写回 `lastUsedAt`。`ping` 只记审计，不更新时间。`tools/call`（四个工具，含成功和失败）既不调用 `touch()`，也不写 `lastUsedAt`。

只拉条目、不走 `initialize` / `tools/list` 的客户端，徽标会一直停在「未使用」。22:21 的截图是这个状态，说明 20:42 那次会话没有留下一次成功的握手 `touch()`。

`updateCredential` 是整段数组的读改写，KV 没有比较并交换。一次使用和一次授权修改撞在一起时，旧的 grants 可能被写回去。

## 修复

### 工具调用进访问记录，握手不进

`initialize`、`ping`、`tools/list`，以及无 id 的通知（`notifications/initialized`），不写审计，也不更新 lastUsed。避免握手把管理页最近 50 条刷满。旧事件如果已经在 KV 里，页面上原有的握手文案仍然能显示。

确认方法是 `tools/call` 之后，先 `markCredentialUsed`，再分发工具。成功、失败、未知工具、参数不是对象，都记一条。未知工具的工具名记成 `tools/call`、原因 `unknown_tool`，不把调用方传入的名字写进日志。参数不是对象时，记该工具名、`denied` / `invalid_params`，然后仍返回原来的 JSON-RPC 错误。

`get_code` 成功的事件带 `entryId`、`issuer`、`account`、`sourceId`。事件类型没有 secret、验证码、令牌字段。`list_entries` 成功仍把 `reason` 记成 `entries:N`，页面不展示这一项，它只是条数。

`succeed` 仍然先写审计。写失败时四个工具都返回 `audit_unavailable`，不返回条目或验证码。`markCredentialUsed` 的失败被吞掉：丢一个时间不能拒绝这次调用，也不能为此去重写凭据。

### lastUsed 独立键

键是 `mcp:last-used:{credentialId}`，值是十进制毫秒，无 TTL。工具调用只写这一键，不读、不写 `mcp:credentials`。

管理端 `GET /mcp` 和凭据 `PUT` 的响应用 `viewCredential`：展示 `max(记录里的 lastUsedAt, 独立键)`。删除凭据时 `forgetLastUsed` 去掉这一键。批量 `get` 失败时退回逐键读取。

### 读取有上限

新键形如 `mcp:audit:0` + 16 位（`9_000_000_000_000_000 - at`）+ `:` + 6 字节 base64url。前缀 `mcp:audit:0` 按字典序是新的在前。`expirationTtl` 仍是 90 天（`AUDIT_TTL = 90 * 24 * 60 * 60`）。

`readAudit` 用 `list.call(kv, { prefix, limit, cursor })`。管理页 `AUDIT_LIMIT` 是 50，单次读取上限 `AUDIT_PAGE` 是 1000。先取前缀 `mcp:audit:0` 的前 `limit` 条。不够时才扫前缀 `mcp:audit:1`（旧键 `mcp:audit:{毫秒}` 以 1 开头），最多 `AUDIT_LEGACY_SCAN_CAP` 5000 条，按时间倒序补满窗口，然后只 `get` 选中的键。没有 `list`，或 `list` 抛错，返回 `[]`，设置页保持可读。没有新增定时器或出站循环。

旧键超过 5000 条、同时新键不足一页时，最新的旧事件可能落在这次扫描窗口外面。一天、一个用户的日志放得下。

## 历史 20:42 补不回来

没有列出、也没有写入生产 KV。不能断言那一次调用当时有没有落成 `mcp:audit:{毫秒}:{后缀}`。

能确定的是：

- 页面当时显示「还没有访问记录」，符合「写成功、拆开的 `list` 被吞掉」这条路径。若键还在，部署后的读取能在 5000 条旧键窗口和最近 50 条里把它显示出来。本改动不会编造这一行。
- 徽标当时是「未使用」，符合工具调用不写 `lastUsedAt`。没有可恢复的 20:42 时间戳。部署之后，下一次真实工具调用才会把徽标改成这次调用的时间。

## 仍会记、但不更新徽标的请求

速率限制在解析方法之前扣桶，超限记为工具 `request`、原因 `rate_limited`，不更新 lastUsed。把扣桶挪到认出 `tools/call` 之后，畸形体会绕过限制，所以保持这个顺序。

无令牌、坏令牌，以及 MCP 关闭，仍记为工具 `request`（原因 `credential` 或 `disabled`）。简报只要求握手不记。这些行仍可能占最近 50 条。

## 改动文件

- `web/apps/worker/src/mcp.ts`：握手不审计、不更新时间；`tools/call` 更新 lastUsed；非法参数与未知工具写入审计。
- `web/apps/worker/src/mcp-store.ts`：独立 lastUsed 键；新审计键；`list.call`；前缀加 limit 的读取和旧键补页。
- `web/apps/worker/src/mcp-admin.ts`：列表和更新响应合并 lastUsed；删除凭据时丢掉该键。
- `web/apps/worker/tests/mcp.test.ts`：四工具、失败调用、lastUsed、审计不含 secret/验证码/令牌、`this` 绑定、旧键、并发授权、删除。

第一提交没有改 `McpPage`、文案和 `mcp-settings-demo.tsx`。凭据卡文案是第二提交，见下文。

## 验证

在本工作树重跑：

| 检查 | 结果 |
| --- | --- |
| `web/apps/worker` `tsc --noEmit` | 退出码 0 |
| `web/apps/worker` `vitest --run` | 7 个文件，122 通过 |
| `web/apps/auth` `tsc --noEmit` | 退出码 0 |
| `web/apps/auth` `vitest --run` | 29 个文件，209 通过，1 失败 |
| `web` 下 `npm run build:auth` | 退出码 0，37 个静态页 |

auth 的唯一失败是 `tests/extension-cache.test.ts:135`：期望 issuer `"updated"`，实际 `"saved"`。与上一轮对齐报告在尖端上看到的是同一条，这次没有改那条路径。

`mcp.test.ts` 现在 43 条。第一提交的 40 条覆盖：`initialize` / `ping` / `tools/list` 不产生审计、也不设置 lastUsed；随后 `list_sources`、`list_tags`、`list_entries`、成功的 `get_code` 各有一条 `ok`；不存在的 `get_code` 为 `denied` / `not_found`；`list_entries` 的 `limit: 0` 为 `denied` / `invalid_params`。成功的 `get_code` 带 issuer、account、sourceId。整段审计 JSON 不含夹具 secret、当次验证码、`nextCode`、令牌，也不匹配 `nextCode|secret|tokenHash`。管理接口上的 `lastUsedAt` 是最近的毫秒；`mcp:credentials` 里该字段仍为空，grants 不变；`mcp:last-used:{id}` 等于展示用的时间。审计 `put` 的 `expirationTtl` 为 90 天。另有：`list` 在错误 `this` 时抛 `Illegal invocation`、以方法调用则设置页仍能列出事件；旧键和新键能一起读出；lastUsed 写入期间改掉的 grants 不会被使用记录盖回；删除凭据会删掉 lastUsed 键。第二提交另加 3 条：密封设置里的自定义名「个人」盖过邮箱，响应不含该邮箱，也不含夹具里的 WebDAV 口令；只有备注、或只有旧键 `ente`、或只有明文备注时用那一条；没有可用名称、名字本身是邮箱、或设置盒损坏时，Ente 为 `Ente Auth`、被写成邮箱的保险库名为 `Vault`，接口仍是 200。auth 的 `mcp-card.test.ts` 3 条核对三语默认名、一源一行，以及凭据卡不再画「创建于」和重复徽标。

生产探针只打了 `POST https://auth.oonn.me/mcp` 的 `ping`。无 `Authorization`，以及 `Bearer` 一个明显非法的占位符，都是 HTTP 401，正文 `UNAUTHORIZED` / `A valid MCP credential is required`。第二提交在 2026-12-23 15:02 UTC 又打了一次，结果相同。关闭 MCP 时这里会是 403，所以端点活着且开关是开的。这是当前线上版本（deploy-20261223-10），不是本分支。没有使用真实令牌。

## 凭据卡文案

22:43 的同一张卡把授权写成「保险库 · 全部验证码」和邮箱再加一遍「全部验证码」，「未使用」徽标和「创建于 12月23日 20:40」各占一处。

### 名称从哪来

Ente 绑定写进 `providers[].displayName` 的是账号邮箱（`bind-account.ts`）。数据源页的标题不用这个字段：保险库用明文 `vault:meta.displayName`，空着就显示「保险库」；Ente 用密封在 `vault:meta.settings` 里的 `sourceLabels[id].name`。备注字段后来从编辑框拿掉了，旧记录里的 `note` 还在。邮箱只作数据源页名称下面的那一行。

`GET /api/v1/mcp` 的 `sources[].name` 以前直接回 `displayName`。现在按这个顺序取，空的、超长的、以及形如邮箱的值都跳过；一个都不剩就用默认名，不回邮箱，也不回 source id：

1. `sourceLabels[sourceId].name`
2. `sourceLabels[sourceId].note`
3. 旧的共用键 `sourceLabels.ente`（只用于 Ente）
4. 登记上的明文 `note`；保险库再认 `displayName`
5. `Vault` 或 `Ente Auth`。页面把这两个默认名译成「保险库 / 保險庫 / Vault」和「Ente Auth」

设置盒用保险库密钥密封，里面还有 WebDAV 口令。这里只拷贝 name 和 note，明文随即清零，其余字段不进响应。没有密钥、盒子对不上、或写出来的就是邮箱，都退回默认名，管理接口仍返回 200。

`list_sources` 仍返回登记上的 `displayName`。授权模型没有改。

卡和授权编辑框再挡一层：接口若仍给了邮箱、空串或 source id，页面画默认名。

### 卡上的两行

授权改成一源一行，同一源只出现一次。「全部验证码」收成「全部」（繁中同样是「全部」，英文 All）。按标签只写标签名，例如「保险库 · work」。

「创建于」换成上次使用。有 `lastUsedAt` 时是一行「上次使用 12月23日 20:42」；从没用过才写「未使用」。这两句不再做成徽标。过期仍用「已过期」徽标，过期时间留在同一行。

三语同步改了 `aw_mcp_last_used`。范围用的是已有的 `aw_mcp_source_all`，没有新造一句「全部验证码」。

### 这一提交改的文件

- `web/apps/worker/src/mcp-vault.ts`：打开设置盒，只读 `sourceLabels`。
- `web/apps/worker/src/mcp-admin.ts`：`sources[].name` 按上面的顺序取。
- `web/apps/worker/tests/mcp.test.ts`：自定义名、备注、默认名、邮箱不出现、损坏的设置盒。
- `web/apps/auth/src/components/auth-workers/mcp-card.ts`：卡上的名称和一源一行。
- `web/apps/auth/src/components/auth-workers/McpPage.tsx`：上次使用一行；徽标不再重复时间。
- `web/apps/auth/src/i18n/mcp.ts`：三语「上次使用 / Last used」。
- `web/apps/auth/src/pages/mcp-settings-demo.tsx`：已使用、未使用两态；镜像源的名字是邮箱，用来核对卡上不画它。
- `web/apps/auth/tests/mcp-card.test.ts`：三语默认名、短范围、卡上没有创建时间和重复徽标。

## 截图

截图用合成夹具 `web/apps/auth/src/pages/mcp-settings-demo.tsx`，`NEXT_PUBLIC_VAULT_DEMO=1` 下 `next dev`，Chromium 无头打开 `/mcp-settings-demo`，时区 Asia/Singapore，语言 zh-CN。生产构建不带这个开关，该页不会画出夹具。深色是文档根上的 `dark` class（主题 `colorSchemeSelector: "class"`）。

OpenMos 两个源都是「全部」，`lastUsedAt` 固定为 2026-12-23 20:42 SGT。镜像源在接口数据里的名字是绑定邮箱。Mirror reader 没有 `lastUsedAt`，范围是「保险库 · work」。访问记录非空。页面上没有验证码或令牌。

| 视口 | 浅色 | 深色 |
| --- | --- | --- |
| 1280 宽 | [shots/mcp-audit-1280-light.png](shots/mcp-audit-1280-light.png) | [shots/mcp-audit-1280-dark.png](shots/mcp-audit-1280-dark.png) |
| 390 宽 | [shots/mcp-audit-390-light.png](shots/mcp-audit-390-light.png) | [shots/mcp-audit-390-dark.png](shots/mcp-audit-390-dark.png) |

四张都是整页，没有横向溢出（`scrollWidth` 等于 `clientWidth`）。浅色背景 `rgb(255, 255, 255)`，深色 `rgb(0, 0, 0)`，`html` class 分别为 `light` 和 `dark`。四张正文计数相同：「上次使用」1，「未使用」1，「创建于」0，「全部验证码」0，「最近使用」0，绑定邮箱 0，「保险库 · 全部」1，「Ente Auth · 全部」1，「保险库 · work」1。访问记录里的 `mail@example.com` 是条目账号，不是数据源名称。
