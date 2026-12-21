# Ente Cloud 只读接入

本分支提供浏览器侧全量读取服务、列表投影和状态组件。页面接线与功能启用由集成分支负责。审查基线为 `origin/feat/auth-workers-v0.1`（`1b050d3`），并参照 [上游审查](upstream-audit.md) 和 DEVELOPMENT.md 第 8 节。

## 链路

```mermaid
flowchart TD
    A[共享 Accounts 邮箱验证与 SRP] --> B[完成服务端要求的二次验证]
    B --> C[集成层交付内存 token 与主密钥]
    C --> D[GET /authenticator/key]
    D --> E[复用 WASM decryptBox 解封 Auth 密钥]
    E --> F[GET /authenticator/entity/diff 从 sinceTime=0 开始]
    F --> G[按 ID 合并，最大 updatedAt 推进，直至空页]
    G --> H[复用 WASM decryptMetadataJSON 和 Web URI 解析器]
    H --> I[只读条目与同步统计]
    D -->|401| J[会话过期并重新登录]
    F -->|401| J
```

## 认证与环境核对

| 项目 | 状态 | 代码与部署条件 |
| --- | --- | --- |
| 邮箱一次性验证码 | 已接通（上游代码层），待真实账号验收 | Auth 页面复用共享 Accounts 页面。调用 `sendOTT` 和 `verifyEmail`，由 `services/user.ts` 委托 prelogin WASM。 |
| 密码与 SRP | 已接通（上游代码层），待真实账号验收 | 共享 `pages/credentials.tsx` 获取 `getSRPAttributes`，派生 KEK 后调用 `verifySRP`，处理返回的二次验证会话或已认证凭据。 |
| 服务端 OTP 二次验证 | 已接通（上游代码层），待真实账号验收 | 邮箱与 SRP 路径都识别 `twoFactorSessionID`。共享 `pages/two-factor/verify.tsx` 通过 `verifyTwoFactor` 完成验证，再解锁账户。 |
| 会话有效性与 401 | 已接通（代码层），待真实账号验收 | 共享 `services/session.ts` 经 WASM 查询 `/users/session-validity/v2`，识别失效或密码变化。原 Auth 页对 401 提示过期。新读服务对密钥及 diff 的 401 返回 `session-expired`。上游无独立 refresh 契约，`enteSessionRefresh` 禁用。 |
| 退出 | 已接通（上游代码层），待真实账号验收 | Auth `account-keys.ts` 从标签页会话解封主密钥，`authenticated-session.ts` 缓存 WASM 会话。 `authLogout` 清除它并调用 `accountLogout`，后者尝试 POST `/users/logout`，清理会话、本地和 KVDB。集成层须在退出时同时中止读取并丢弃内存凭据及视图。 |
| 自定义域/API origin | 被 flag 禁用，待生产边缘验收 | `ente-base/origins.ts` 默认 `https://api.ente.com`，上游支持 KV 的 `apiOrigin` 和构建环境 `NEXT_PUBLIC_ENTE_ENDPOINT`。新 Cloud reader 校验请求目标为官方 API origin，禁止重定向。Museum 源码处理预检并回显 Origin，生产边缘尚未验证。浏览器 fetch 对预检失败和常见网络错误都可能报告 TypeError，界面提示两种可能。 |
| Accounts Passkey 交接 | 已启用（轮询交接） | 上游默认跳转 `accountsUrl/passkeys/verify` 并带 `/passkeys/finish` 回调，官方 Accounts 的主机白名单不含 `auth.oonn.me`，所以本站改走官方 `pollOnly` 分支：在 `accounts.ente.io` 完成 assertion 后，用 `GET /users/two-factor/passkeys/get-token` 取回结果，令牌不进 URL。实现见 `apps/auth/src/services/auth-workers/ente-passkey-handoff.ts` 与 `EntePasskeyHandoff.tsx`。真实账号验收待补。 |
| Workers 内存登录 | 待集成及真实账号验收 | 现有共享页面调用 `saveAuthToken` 写浏览器 KV，部分路径还保存本地账户信息。集成应复用共享验证服务或 WASM，将已完成全部验证的凭据交给内存登录控制器，避免进入上游持久化路径。 |

Worker 配置中的 `enteCloudCustomOrigin`、`enteCloudRead`、`enteIncrementalSync`、`enteSessionRefresh`、`enteWrite`、`enteDelete` 均为 `false`；`enteCrossOriginPasskey` 已开启，只走官方轮询交接，真实账号验收待补（见 `upstream-audit.md` 的「Passkey 二次验证」）。

## 集成接口

- 底层复用 `remote.ts` 的密钥接口、diff 分页及 WASM 解密。每次从零开始读取，使用上游的 2500 页大小和最大时间戳游标。非空页若游标不前进则整次报错。密钥接口的 404 沿用上游空账户语义。
- 使用 `disconnectedEnteStatus` 初始化。通过 `syncEnteReadonly({ token, masterKey }, { signal, lastSyncAt, onStatus })` 接收过程状态和最终快照。确保账号与密钥匹配，按连接持有一个 AbortController。开始新同步、切账号、锁定或退出时取消旧请求，并只应用当前连接的结果。401 时丢弃内存凭据并进入重新登录流程。
- 将返回的 `status` 和 `trashedCount` 传给 `SyncStatus`，用 `entries` 渲染列表并按 `readonly` 禁用编辑和删除。 `authenticating` 表示正在获取和解封密钥，登录表单也可在验证期间使用此状态。 `lastSyncAt` 表示最近一次扫完分页的时间，错误时保留调用方传入的上次时间。
- `syncedCount` 仅包括可展示条目。 `failedCount` 汇总最终有效记录的解密和解析失败。 `deletedCount` 统计最终版本为删除标记的唯一 ID。 `trashedCount` 统计可解密、可解析的回收站记录。 `ready` 可以包含失败条目，完整导出还须通过单独的覆盖验收。
- 同步凭据只用于请求头和解封，网络请求禁用浏览器缓存，显示模型只含标签、账号等视图字段。集成 UI 应按文本渲染这些字段。导出后续需要专门的密钥数据接口。

## 待验收

- 专用 Ente 测试账号验证邮箱、SRP、服务端二次验证、过期和退出，并与官方客户端逐条核对解密和展示结果。
- 真账号或受控 Museum 验证超过 2500 条、多页同时间戳边界、并发更新和删除。当前使用 Web 上游的严格时间游标，页边界同时间戳覆盖仍待确认。
- 从 `https://auth.oonn.me` 验证官方生产边缘的浏览器预检及已认证请求。
- 按上游官方格式验证导出后重新导入，包括 TOTP、HOTP、Steam、回收站及失败记录的覆盖。此分支的夹具仅使用虚构数据。
