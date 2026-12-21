# Ente Auth 上游审查

> 历史说明：Auth Workers 已更名为 OnMe。

审查日期为 2026 年 12 月 21 日，时间均为新加坡时间。以下源码路径均相对于 `/data/workspace/auth-workers/upstream`。`git rev-parse HEAD` 返回 `d4ebed04f433f44f32a8825531ff7078f348a455`，分支为 `main`。[固定版本](https://github.com/ente-io/ente/tree/d4ebed04f433f44f32a8825531ff7078f348a455)

## 取样与许可证

克隆前，GitHub 仓库 API 返回约 805,769 KB 的仓库大小指标，作为完整仓库的量级参考。执行 `git clone --depth=1 --filter=blob:none --sparse https://github.com/ente-io/ente upstream`，再使用以下非锥形 sparse 规则。Rust、mobile 和 server 的精确文件仅用于核对协议、导出和跨域规则；未展开这些目录的子树。

```text
/*
!/*/
/web/*
!/web/*/
/web/apps/auth/
/web/apps/accounts/
/web/packages/
/web/scripts/
/rust/crates/auth/src/backup.rs
/rust/crates/accounts/src/auth/api.rs
/mobile/apps/auth/lib/ui/settings/data/export_widget.dart
/mobile/apps/auth/lib/models/export/ente.dart
/server/cmd/museum/main.go
/server/pkg/api/passkeys.go
/server/pkg/controller/passkeys.go
/rust/crates/accounts/src/login.rs
/rust/crates/accounts/src/sessions.rs
/rust/crates/accounts/src/security.rs
/rust/crates/auth/src/vault.rs
/rust/bindings/wasm/auth/src/lib.rs
/rust/bindings/wasm/lib/src/prelogin.rs
/rust/crates/core/src/crypto/argon.rs
/rust/crates/core/src/crypto/blob.rs
/rust/crates/core/src/crypto/secretbox.rs
/server/pkg/utils/config/config.go
/server/configurations/production.yaml
/server/pkg/controller/user/passkey.go
/rust/crates/accounts/src/auth/srp.rs
/rust/crates/accounts/src/lifecycle.rs
```

根目录 `LICENSE` 为 GNU AGPL 第 3 版。使用 `git ls-tree -r --name-only HEAD` 检索 LICENSE、LICENCE、NOTICE 和 COPYING，根目录匹配 `LICENSE`，`web/`、`web/apps/`（包括 Auth 和 Accounts）及 `web/packages/` 均无单独的同类文件。以根许可作为上游 Web 自有代码的基线，未发现独立文件声明的例外。锁文件中的第三方依赖和字体等资产仍须按各自条款盘点，发行时应保存版权、修改说明与相应源码获取方式。

## 工具链和构建实测

`web/README.md` 要求 Node、Rust 和 `npm ci`。`web/package.json` 固定 npm 11.12.1，无顶层 Node engines，审查路径无 `.nvmrc`。`web/Dockerfile` 和 `.github/workflows/deploy-web-apps.yml` 采用 Node 24，实测使用 box1 的 Node 22.23.3。根据 `web/package-lock.json`，Next.js 为 16.5.2（engines.node >=20.9.0），React 和 React DOM 为 19.3.1，TypeScript 为 6.0.3，wasm-pack 为 0.15.1。上游锁文件为 `web/package-lock.json`，`web/.npmrc` 设置了 `ignore-scripts=true`。

`web/apps/auth/next.config.js` 继承 `web/packages/base/next.config.base.js` 的 `output: "export"`，Webpack 开启异步 WebAssembly。Auth 使用 Pages Router，抽查未发现 `getServerSideProps` 或 API 路由。认证和验证码读取依靠浏览器访问 Museum。源码表明目标为静态导出，构建产物和路由仍需实测。

在 `upstream/web` 中先执行 `npx --yes npm@11.12.1 ci --workspace auth --workspace ente-prelogin-wasm --include-workspace-root --no-audit --no-fund`，npm 报告 14 秒安装 471 个包。首次构建在 prelogin 脚本报 `sh: 1: wasm-pack: not found`（127）。随后于 22:58:29 启动完整的可见 workspace 安装，执行 `npx --yes npm@11.12.1 ci --no-audit --no-fund`，15.296 秒安装 546 个包。再执行 `npx --yes npm@11.12.1 run build:auth`，耗时 1.220 秒，至 22:58:46 完成该轮尝试。完整安装后的构建输出如下。

```text

> ente-web@0.0.0 build:auth
> npm run build:prelogin-wasm && npm run build:auth-wasm && npm exec --workspace auth -- next build --webpack


> ente-web@0.0.0 build:prelogin-wasm
> npm run build --workspace ente-prelogin-wasm


> ente-prelogin-wasm@0.0.0 build
> wasm-pack build ../../../../rust/bindings/wasm/prelogin --target bundler --out-dir ../../../../web/packages/wasm/prelogin/pkg --no-pack

Downloading release from https://github.com/wasm-bindgen/wasm-pack/releases/download/v0.15.1/wasm-pack-v0.15.1-x86_64-unknown-linux-musl.tar.gz
wasm-pack has been installed!
Error: crate directory is missing a `Cargo.toml` file; is `../../../../rust/bindings/wasm/prelogin` the wrong directory?
Caused by: crate directory is missing a `Cargo.toml` file; is `../../../../rust/bindings/wasm/prelogin` the wrong directory?
npm error Lifecycle script `build` failed with error:
npm error code 1
npm error path /data/workspace/auth-workers/upstream/web/packages/wasm/prelogin
npm error workspace ente-prelogin-wasm@0.0.0
npm error location /data/workspace/auth-workers/upstream/web/packages/wasm/prelogin
npm error command failed
npm error command sh -c wasm-pack build ../../../../rust/bindings/wasm/prelogin --target bundler --out-dir ../../../../web/packages/wasm/prelogin/pkg --no-pack
```

本次阻塞来自上游构建要求与 sparse 取样范围不匹配。wasm-pack 下载成功，随后因 prelogin 的 Rust crate 清单未签出而退出，尚未运行 Auth WASM 或 Next.js。没有生成 `web/apps/auth/out`，也没有磁盘耗尽错误。两份 WASM workspace 的 `package.json` 分别依赖 `rust/bindings/wasm/prelogin` 和 `rust/bindings/wasm/auth`。下一轮可用上游 Node 24 和相同 npm，在有足够空间的 CI 上按锁定提交提供 Rust workspace 清单、锁文件、两个 binding 及其传递依赖，先原样重跑，再检查 HTML、JS、WASM 和深层路由。此次未修改上游配置。

Workers Static Assets 可根据文件布局匹配无扩展名的 HTML 路径。产物生成后，应通过本地 Wrangler 验证 `/auth`、`/passkeys/finish`、404、查询参数和 WASM 资源加载，再决定 HTML 路由设置。当前仅完成文档和配置比对，Workers 产物兼容性未实测。[Cloudflare HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/)

克隆前 `df -h /data` 为 84% 已用、约 3,379 MB 可用，`du -sh .` 为 40 KB。清理前为 90% 已用、约 2,150 MB 可用，工作目录约 1,298 MB（`du -sm`），专用 npm 缓存约 244 MB。删除本轮安装生成的两个 `node_modules` 和专用 npm 缓存，未发现待删除的 `.next` 或 `out`。清理后恢复为 84% 已用、约 3,379 MB 可用，工作目录约 13 MB。可用容量为按 `df -h` 显示值折算的近似值。

## 登录、会话与解锁

| 环节               | 源码证据和行为                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 登录和邮箱         | `web/apps/auth/src/pages/login.tsx` 和 `verify.tsx` 使用共享 Accounts 页。查看 `web/packages/accounts/pages/login.tsx`、`components/auth/LoginForm.tsx` 及 `pages/verify.tsx` 的 `verifyEmail`。Museum 在 `server/cmd/museum/main.go` 注册 POST `/users/ott` 和 POST `/users/verify-email`。                                                                                                                                                                                                                             |
| 密码               | `web/packages/accounts/pages/credentials.tsx` 和 `services/srp.ts` 的 `getSRPAttributes`、`verifySRP` 通过 prelogin WASM 处理 SRP。Museum 注册 GET `/users/srp/attributes`、POST `/users/srp/create-session` 和 POST `/users/srp/verify-session`。`rust/crates/accounts/src/auth/api.rs` 的 `derive_kek` 使用服务返回的盐及成本参数派生 KEK，再派生 SRP 登录子密钥；底层 Argon2id 见 `rust/crates/core/src/crypto/argon.rs`。密码解锁账户主密钥的行为亦见 [Ente Auth FAQ](https://help-content.ente.io/help/auth/faq/)。 |
| 二次验证           | `web/packages/accounts/pages/two-factor/verify.tsx` 调用共享验证界面，Museum 注册 POST `/users/two-factor/verify`。Passkey 使用 Accounts 页及 Museum 的 `/users/two-factor/passkeys/` 下的 POST `begin`、POST `finish` 和 GET `get-token`（注册见 `server/cmd/museum/main.go:752-757`）。邮箱或密码响应按服务端要求进入二次验证，详见共享 `verify.tsx`、`credentials.tsx` 和 `services/passkey.ts`。Passkey 的两种交接方式与本站取舍见下节「Passkey 二次验证」。                                                                                                                                                                   |
| 会话有效性         | `web/packages/accounts/services/session.ts` 通过 WASM 检查保存的 token，Museum 注册 GET `/users/session-validity/v2`。共享检查区分有效、无效和密码变化，部分情况更新本地 SRP 属性。Auth 的 `web/apps/auth/src/pages/auth.tsx` 遇到 401 提示会话过期。未找到独立 refresh-token 续期契约。会话列表及撤销接口见 `web/packages/accounts/services/sessions.ts`。                                                                                                                                                              |
| 密钥生命周期和退出 | `web/apps/auth/src/services/account-keys.ts` 通过 `web/packages/base/session-storage.ts` 调用 WASM `decryptBox` 读取标签页的密钥封装。Auth 的 `services/authenticated-session.ts` 建立 WASM 会话缓存，`services/logout.ts` 先清除该缓存，再通过 `web/packages/accounts/services/logout.ts` 清理账户状态。远程退出为 POST `/users/logout`。扩展还有缓存和解锁状态清理。移植时应单独核对上游会话持久化行为与项目默认仅内存保存 token 的要求。                                                                              |

## 读取、增量与官方导出

- `web/apps/auth/src/services/remote.ts` 以已认证请求 GET `/authenticator/key`，读取 `encryptedKey` 和 `header`，用账户主密钥调用 WASM `decryptBox` 解开 Auth 密钥，404 视作无 Auth 密钥。此处 `header` 传作 nonce。
- 普通 Web 版调用 GET `/authenticator/entity/diff`，以 `sinceTime=0` 开始，`limit=2500`，以最大 `updatedAt` 前进直到空页。响应含 `diff` 和可选微秒 `timestamp`，后者用于计算时钟偏移。每条含 `id`、可空的 `encryptedData` 和 `header`、`isDeleted`、`updatedAt`。以 ID 合并，遇删除标记从 Map 移除。扩展另用 `extension-cache.ts` 和 `extension-diff.ts` 保存带游标的快照并续拉。未验证服务端同时间戳边界、断线续拉及多页完整性。
- `remote.ts` 将记录密文和头交给 WASM `decryptMetadataJSON`，解出的 JSON 值应为 URI 字符串。底层加密接口见 `rust/bindings/wasm/auth/src/lib.rs` 和 `rust/crates/core/src/crypto/` 下的 `blob.rs`、`secretbox.rs`。UI 解析失败会跳过条目，并过滤 `trashed`，因此 UI 列表数量不能直接作为完整备份证据。`web/apps/auth/src/services/code.ts` 支持 TOTP、HOTP 和 Steam 的解析或生成分支，兼容性仍待验收。
- Web Auth 的 `pages/auth.tsx` 及其服务中未发现官方备份导出入口。移动端实际入口为 `mobile/apps/auth/lib/ui/settings/data/export_widget.dart`，提供 TXT、HTML 及加密 JSON。TXT 每行写一个条目的 `rawData`，跳过 `hasError`，移除算法值中的 `Algorithm.` 前缀并把逗号编码为 `%2C`。HTML 由独立 `html_export.dart` 实现，其模板未纳入本次取样。
- 加密 JSON 的结构由 `mobile/apps/auth/lib/models/export/ente.dart` 和 `rust/crates/auth/src/backup.rs` 交叉印证。版本为 1，字段为 `version`、`kdfParams`（`memLimit`、`opsLimit`、`salt`）、`encryptedData`、`encryptionNonce`。盐、密文和加密头使用 Base64，`encryptionNonce` 承载加密头。移动端用独立导出密码处理 UTF-8 明文，Rust 实现复用 Argon 与 libsodium 兼容的 blob 接口。官方 CLI 文档确认明文为逐行 OTPAuth URI，CLI 备份包含回收站条目。未验证移动端与 CLI 的条目覆盖范围一致，也未实测官方往返导入。[Ente 导出文档](https://help-content.ente.io/help/auth/migration/export) · [Ente CLI Auth 文档](https://help-content.ente.io/help/cli/auth)

## 自定义域名和官方回调

以 `https://auth.oonn.me` 为目标源，浏览器到 `https://api.ente.com` 的带认证头读取是跨源请求。固定版本 Museum 的 `cors()` 会回显 Origin 并处理预检，因此源码层面允许该来源；生产边缘响应、浏览器预检及认证请求尚未验证。官方 Accounts 会拒绝回到 `https://auth.oonn.me/passkeys/finish` 的 Web 回调，因为 `auth.oonn.me` 不在其官方回调主机白名单。WebAuthn 的 RP ID 受执行验证的页面来源约束，项目域名无法直接使用官方 RP 的凭据；官方生产 RP ID 和相关来源授权未实测。`enteCrossOriginPasskey` 已按源码证据开启，只走官方轮询交接，不再依赖被拒绝的回调（见下节）；`enteCloudCustomOrigin` 仍关闭。证据见 `server/cmd/museum/main.go`、`web/apps/accounts/src/services/passkey.ts` 和 [WebAuthn 规范](https://www.w3.org/TR/webauthn/)。

### Passkey 二次验证

官方的二次验证 Passkey 只在 Ente 自己的源上完成，回本站有两条路，只有第二条我们走得通：

- **回跳交接（我们走不通）**。`web/packages/accounts/services/passkey.ts:19-43` 用服务端返回的 `accountsUrl` 拼出 `/passkeys/verify`，参数带 `clientPackage`、`passkeySessionID` 和 `redirect=<当前源>/passkeys/finish`。Accounts 的 `web/apps/accounts/src/services/passkey.ts` 判定回跳：`isAllowedRedirectScheme` 放行 http/https/ente/enteauth/entelocker/ensu/ente-cli；`shouldRestrictToWhitelistedRedirect` 在 Accounts 主机以 `localhost`、`.ente.com`、`.ente.io`、`.ente.sh` 结尾时收紧；`_isWhitelistedRedirect` 只允许 `ente.space`、`*.ente.com`、`*.ente.io`、`*.ente.sh`。生产 Accounts 在 `accounts.ente.io`，于是 `auth.oonn.me` 被 `parseRedirectURLParam` 拒掉，页面落到 `unknownRedirect`（`web/apps/accounts/src/pages/passkeys/verify.tsx:84-88`）。Service 端不看回跳地址，`server/pkg/api/user.go` 的 `FinishPasskeyAuthenticationCeremony` 只负责完成校验并发布结果。
- **轮询交接（已采用）**。同一页有 `pollOnly` 分支（`verify.tsx:73-83`）：`clientPackage` 必须是 `io.ente.auth.web` 且不能带 `redirect`，校验完成后页面提示回到发起登录的窗口，结果由发起方用 `GET /users/two-factor/passkeys/get-token?sessionID=` 取回。服务端在 `GetKeyAttributeAndToken(..., publishForPolling=true)` 里把封好的响应写入 `passkey_login_sessions.token_data`（`server/pkg/repo/passkey/passkey.go:305-352`），只在验证后 2 分钟内、最多取 2 次。Web 扩展本来就走这条（`web/packages/accounts/services/passkey.ts:34-36`），Rust 客户端对应 `check_passkey_status`（`rust/crates/accounts/src/client.rs:602-623`：400 视为未验证，404/410 视为会话失效）。

本站实现：`web/apps/auth/src/services/auth-workers/ente-passkey-handoff.ts` 负责拼轮询 URL 与结果判定，`web/apps/auth/src/components/auth-workers/EntePasskeyHandoff.tsx` 是交接页，`web/apps/auth/src/pages/verify.tsx` 在该分支内改用这两者并复用上游 `VerifyingPasskey` 的状态机。令牌只在轮询响应里出现，不进 URL、不落盘。2026-12-21 实测 `GET https://api.ente.com/users/two-factor/passkeys/get-token` 对 `Origin: https://auth.oonn.me` 回 `access-control-allow-origin: https://auth.oonn.me`，OPTIONS 预检 200，缺 `sessionID` 回 400 `BAD_REQUEST`。

**RP ID 与 Related Origin Requests**。Museum 的 RP ID 来自配置 `webauthn.rpid`，来源集合来自 `webauthn.rporigins`，旧配置另有 `webauthn.legacy-rpid`/`legacy-rporigins`（`server/pkg/repo/passkey/passkey.go:68-135`）；凭据按 `rp_id` 存放，`GetUserPasskeyCredentials(userID, rpID)` 只取对应 RP 的凭据。所以凭据绑在 Ente 的域，第三方源不能拿它做无授权的 `navigator.credentials.get`。Related Origin Requests 要求 RP 自己在 `https://<rp-id>/.well-known/webauthn` 列出允许的源：实测 `https://ente.io/.well-known/webauthn` 301 到 `https://ente.com/.well-known/webauthn` 且为 404，`https://accounts.ente.io/.well-known/webauthn` 与 `https://api.ente.com/.well-known/webauthn` 均为 404（2026-12-21T18:34Z）。名单只能由 Ente 添加，我们不控制 `ente.com`，因此这条路在不改官方的前提下不可行；轮询交接不需要它，因为 assertion 就在 `accounts.ente.io` 上完成。规范依据：[WebAuthn L3 §5.1.3 Related Origin Requests](https://www.w3.org/TR/webauthn-3/#sctn-related-origin-requests)。

**其他官方交接方式核实**。粘贴会话令牌：上游没有该入口，也没有对应的公开 API，不虚构。扫码或移动端批准：仅用于登录批准，不能替代本次 Passkey 二次验证。恢复密钥：真实存在，`GET /users/two-factor/recover` 与 `POST /users/two-factor/remove`（`server/cmd/museum/main.go:752-754`、`server/pkg/controller/user/passkey.go` 的 `SkipPasskeyVerification`）在 `twoFactorType=passkey` 时用恢复密钥换回登录响应，页面是 Accounts 的 `two-factor/recover`；它要求用户持有恢复密钥。官方网页版（`https://ente.com/auth/`）自己能在 Ente 源上完成 Passkey，登录后可用本部署的官方导出/导入往返。

**未验收项**：真实账号的 Passkey 登录未实测（本线不登录任何 Ente 账号），只核对了源码、公开端点与合成夹具；上线前需要 Roye 用一个开了 Passkey 的账号走一遍。

`web/packages/base/origins.ts` 默认指向 `https://api.ente.com`，支持配置 API origin。`server/cmd/museum/main.go` 的 `cors()` 将请求 Origin 写入允许来源，允许 credentials、`X-Auth-Token` 等头，OPTIONS 返回 200。该证据限于固定源码，Ente Cloud 边缘和将来的项目域名未做运行配置验证。

共享 Accounts 的 `services/passkey.ts` 用当前 Auth origin 拼出 `/passkeys/finish`，交给 Accounts 的 `/passkeys/verify`。Accounts 的 `src/services/passkey.ts` 对官方和本地构建检查允许的协议和主机，生产官方 Web 回调允许 Ente 域名范围，任意自定义域名会被当前规则拒绝。共享 `pages/passkeys/finish.tsx` 还会比较标签页保存的进行中会话 ID，再确认验证结果。扩展有单独轮询分支，本项目的 Web 回调仍应保留原有验证要求。

浏览器通常要求 RP ID 等于验证页面的有效域名或其可注册后缀；相关来源需要 RP 明确授权。把 Auth 放到自定义域名不会授予官方 Passkey 的 RP 权限。官方帮助确认 Accounts 验证站点已迁到 `accounts.ente.com`，生产请求实际选用的 RP ID 和可接受来源集合未实测。[WebAuthn 规范](https://www.w3.org/TR/webauthn/) · [Ente Passkeys](https://help-content.ente.io/help/photos/features/account/passkeys)

## 已定目标与资源快照

Roye 于 2026 年 12 月 21 日确定仓库为 `chuyiyue/AuthWorkers`，部署目标为 OnSaas Cloudflare 账号（ID `22788d96116325ff531105e98c23bc95`，workers.dev 子域 `onw`），目标来源为 `https://auth.oonn.me`。协调员的 `gh repo view` 和 `gh api repos/chuyiyue/AuthWorkers` 均返回 404，按简报确认名称可用，待选定 fork 或抽取形态后再创建。22:59 SGT 的只读核查显示 OnSaas 有 14 个 Worker，无 `auth-workers` 或名称含 auth 的 Worker；有 10 个 KV 命名空间（`per_page=100`），无 `auth-workers` 或 `AUTH_KV`，唯一名称含 auth 的 `inkstone-oauth-kv` 与本项目无关，现有命名空间含 `folder-kv`。账号下 zones 为 `oonn.me`、`oonn.pp.ua`，目标域名的 DoH 查询当时返回 NXDOMAIN。以上为协调员在 `BRIEF-PHASE0.md` 记录的快照。

### OnSaas KV 共享额度

免费额度按 OnSaas 账号共享，每日读 100,000 个键、写 1,000 个键、list 1,000 次，08:00 SGT 重置。Folder 和 Inkstone 已使用账号的 list/write 额度。协调员记录 Folder auth 的空 list 轮询于 12 月 19 日修复，`folder-kv` list 已降为 0，Inkstone 仍约 200 次/日；这是 12 月 20 日 50% 告警的溯源背景。该快照未提供完整账号读写总量或其他命名空间的 list 总量。[Cloudflare KV Pricing](https://developers.cloudflare.com/kv/platform/pricing/)

| 操作 | Auth Workers 日估算示例                                                                            | OnSaas 叠加后及余量                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 读   | 3 台设备 × 10 次同步 ×（2 个清单或检查点键 + 平均 20 个增量键）+ 40 次配置、认证及重试读取 = 700。 | 总量为现有账户读量 + 700。若预留 20% 额度，现有读量须 ≤79,300。                                                              |
| 写   | 30 个操作记录 + 10 个批次索引或检查点 + 20 个配置、备份及重试写入 = 60。                           | 总量为现有账户写量 + 60。若预留 20%，现有写量须 ≤740。                                                                       |
| List | 常规路径 0，显式修复或对账最多 2 次任务 × 5 页 = 10 次。                                           | 已知 Folder/Inkstone 基线约 200，叠加后约 210，加上其他负载才是账户总量。距硬上限约余 790，预留 20% 后其他负载预算约为 590。 |

这些是后续启用 KV 的规划示例和建议阈值。v0.1 的静态前端及 Ente 只读路径设计为零 KV 操作；启用 KV 前应从账号指标核实峰值、重试及其他应用用量，读写余量目前未验证。常规同步按已知键读取版本化清单及有限增量，客户端保存游标、重叠补拉和按操作 ID 去重，兼顾 KV 最终一致性。禁止在启动、定时器或无新增数据时空跑 list，禁止每次同步全量扫描。异常对账和修复限于指定前缀，设置分页、每日预算和退避，达到预算时保留本地待同步操作。

## 阻塞和默认关闭能力

Roye 于 23:00 SGT 将专用 Ente 测试账号留待 v0.1 确定。真实账号解密与官方客户端对照、导出及官方往返导入验证均为 v0.1 的前置待办，须在通过相关能力验收前完成。Phase 0 未注册或登录任何 Ente 账号。证据见 `BRIEF-PHASE0.md` 补充决定三。

下表是拟议的项目 capability flags。每项保持 `false`，待对应验收完成后再启用。

| Flag                                       | 启用条件                                                             |
| ------------------------------------------ | -------------------------------------------------------------------- |
| `workersStaticAssetsVerified`              | 完成原版构建并验证本地 Workers 的静态路由和 WASM。                   |
| `enteCloudCustomOrigin`                    | 用 `https://auth.oonn.me`验证浏览器 CORS 和官方的认证回调。          |
| `enteCloudRead`、`enteIncrementalSync`     | 使用专用测试账号验证官方二次验证、解密一致性、多页、删除及增量重试。 |
| `enteSessionRefresh`                       | 确认上游提供续期契约并验证失效行为。                                 |
| `enteWrite`、`enteDelete`                  | 完成双向互操作和删除验收。                                           |
| `enteCrossOriginPasskey`                   | 已按官方轮询交接源码开启，合成夹具覆盖回跳与轮询判定；真实账号验收待补。 |
| `enteSelfHosted`                           | 验证指定 Museum/Accounts 版本、端点、CORS、回调和解密。              |
| `steamOtp`                                 | 使用官方客户端与合成测试条目验证参数及验证码一致。                   |
| `enteOfficialExport`、`enteCompleteExport` | 验证明文及加密导出往返，并核对回收站、损坏条目及全量覆盖。           |

本阶段完成了源码审查及原版构建尝试。构建产物与部署验收仍待完成。没有创建 GitHub 仓库、部署 Cloudflare 或登录 Ente 账号。
