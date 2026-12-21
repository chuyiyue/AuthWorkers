# 管理员登录

`POST /api/v1/auth/login` 接受 JSON `{username,password}`，成功返回
`{success:true,data:{username}}`。用户名和密码错误均返回相同的 401。
`GET /api/v1/auth/session` 返回 `username` 和 ISO 8601 格式的
`expiresAt`，无有效会话返回 401。`POST /api/v1/auth/logout` 要求有效会话，
成功时以相同属性和 `Max-Age=0` 清除 Cookie。

健康检查保持公开。`/api/v1/config` 及其他 API 需要有效会话。认证接口缺少机密或密码哈希
格式无效时返回 503。所有 API 响应均使用 `Cache-Control: no-store` 和既有安全头。
静态资源仍由 ASSETS 服务，登录页由前端路由处理。

会话 Cookie 名为 `__Host-auth_session`，有效期 8 小时，使用
`HttpOnly; Secure; SameSite=Lax; Path=/`，且为 host-only。Worker 使用
`SESSION_SECRET` 通过 WebCrypto HMAC-SHA256 签名并验证载荷中的 `sub`、`iat` 和
`exp`。退出清除当前浏览器的 Cookie。已签发的副本仍可用至过期，轮换会话机密可使旧会话失效。

登录和退出要求 `Origin` 与请求 URL 同源，若提供 Host 则须匹配请求 URL 的主机及端口。
无 Origin、空 Origin 或 `Origin: null` 均拒绝；非浏览器客户端也须显式发送站点 Origin。
登录正文最大 4 KiB，用户名及密码分别限 128 和 1024 个 UTF-16 代码单元。
两个凭据均经固定长度处理后使用运行时的恒定时间比较，并对结构有效的请求执行密码派生。

## 密码派生与验证

Worker 机密格式为 `pbkdf2-sha256$24000$<saltB64>$<hashB64>`。每次部署通过 WebCrypto
生成独立随机 16 字节盐，使用 PBKDF2-HMAC-SHA256 派生 32 字节验证值，两者均用标准
Base64 编码。部署脚本和 Worker 共用同一派生实现。24,000 次为 CPU 预算下的取舍，
管理员须使用独立且随机生成的高熵密码。

本机 Node 22 WebCrypto 使用合成密码，5 次预热后测量 30 次派生，墙钟中位数
2.68 ms，P95 4.64 ms。本机 Wrangler/workerd 在 5 次预热后执行 100 次完整登录，通过 Linux
`/proc` 统计本地 workerd 进程的累计用户态与内核态 CPU 时间，平均每次登录消耗 7.30 ms。
含本地 HTTP 和 Cookie 签发的墙钟中位数为 9.78 ms，P95 为 15.94 ms，
返回的 Cookie 经会话接口验证成功。Cloudflare Workers Free 每请求 CPU 预算为 10 ms。
本地进程平均值包含运行时开销，线上单次请求 CPU 用量仍待获授权部署后复验。
[Cloudflare Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)

本地 `npm run typecheck` 通过，`npm test` 为 29/29。覆盖口令派生往返、凭据错误、
会话验签与过期、退出、API 鉴权、Origin、并发限流及缺失机密。

## 限流

每个 Worker isolate 按 Cloudflare 提供的 `CF-Connecting-IP` 计数，每 15 分钟允许
5 次失败或尚未验证完成的尝试，超限返回 429 和 `Retry-After`。没有可信边缘信息时共用
一个额度。内存最多保存 4096 个来源窗口，满额时拒绝新来源直到有窗口过期。
重启和流量调度到其他 isolate 会影响计数。纯 KV 的最终一致性也无法提供严格的分布式计数；
未来如需严格限流，应采用边缘限流或 Durable Object 协调。

## 仓库设置与手动部署

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中设置以下项目。

| 类型 | 名称 | 用途 |
| --- | --- | --- |
| Variable | `ADMIN_USERNAME` | 管理员名称，未设置时为 `alone` |
| Secret | `ADMIN_PASSWORD` | 随机生成的独立访问密码，真实值由 Roye 决定 |
| Secret | `SESSION_SECRET` | 独立随机会话签名密钥，建议至少 32 个随机字节并以 Base64 保存 |
| Secret | `CLOUDFLARE_API_TOKEN` | 目标帐号的 Workers 部署令牌 |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | 目标 Cloudflare 帐号 ID |

经授权后，从 GitHub Actions 手动运行 **Auth Workers deploy**。Workflow 使用与构建 CI
相同的 Node/npm/Rust 和 `build:auth` 步骤，从选定提交构建静态产物并检查 HTML、JS
和 WASM，随后执行 Worker 类型检查及测试。部署脚本将用户名作为 Worker 变量传入
Wrangler，再经 stdin 分别写入 `ADMIN_PASSWORD_HASH` 与 `SESSION_SECRET`。原始密码
仅进入派生进程环境。部署与两次机密更新为独立操作；首次部署在两项机密均写入前会返回
503。若中途失败，检查目标 Worker 后以相同仓库设置重跑手动 workflow。

GitHub 要求手动 workflow 文件先存在于默认分支，之后才能通过 `workflow_dispatch`
运行。真实凭据待 Roye 确定，本分支的验证仅使用本地合成凭据。
