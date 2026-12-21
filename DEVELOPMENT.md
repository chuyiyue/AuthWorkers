# Auth Workers --- 完整开发规范

> 状态：待实现 / 技术设计规范。项目名称暂定 Auth Workers。本文不代表已完成源码审计或部署验证。

## 1. 项目定位

基于 [Ente Auth](https://ente.com/auth/) 官方 Web 客户端二次开发，最大程度保留其 UI、框架、组件、国际化、认证和加密实现。新增 Cloudflare Workers 原生部署、KV 独立保险库、Ente 账号数据源、完整解密导出和备份恢复功能。

-   无需 VPS、Docker、D1、R2 或传统数据库；KV 为唯一必需的持久化存储。
-   支持 Ente Cloud、自托管 Ente 和独立 KV 数据源。
-   用户可以只登录 Ente，直接解密并导出完整 OTP 数据，无需创建 KV 保险库。
-   所有 OTP 明文、保险库主密钥及备份解密过程仅存在于客户端；明文文件仅由用户主动下载。
-   优先满足个人使用和 Cloudflare 免费额度，默认单用户部署。

## 2. 上游审查与实施前置条件

上游：https://github.com/ente-io/ente 。候选目录：`web/apps/auth`、`web/apps/accounts`、`web/packages`、`mobile/apps/auth`、`server`。实际路径和依赖以固定 commit 为准。

Phase 0 必须完成：

-   [ ] 固定上游 commit SHA，记录许可证、构建工具、依赖版本及源码路径。
-   [ ] 构建原版 Web Auth，验证 Next.js 静态导出与 Workers Static Assets。
-   [ ] 从源码确认登录、邮箱验证、密码认证、二次验证、会话刷新及退出流程。
-   [ ] 确认 Auth 数据读取、分页、增量同步、删除标记、加密格式和密钥生命周期。
-   [ ] 验证自定义域名 CORS、Passkey RP ID 与官方认证回调限制；不绕过二次验证。
-   [ ] 使用专用测试账号验证解密结果与官方客户端一致，核对导出格式。
-   [ ] 形成 `docs/upstream-audit.md`，记录实际文件、接口、测试结果和阻塞项。

禁止虚构 Ente API、字段或加密协议。未验证的能力必须通过 capability flag 禁用。若静态构建失败，先最小化适配；如确需替代构建方式，记录 ADR 后再实施。

## 3. 技术架构

``` mermaid
flowchart TD
  UI[Ente Auth Web UI] --> Core[客户端 OTP / Crypto / Sync]
  Core --> P[Provider Adapter]
  Core --> B[本地导出与备份]
  Core --> I[IndexedDB 密文缓存]
  P --> E[Ente Provider]
  P --> K[KV Provider]
  E --> EC[Ente Cloud / Self-hosted]
  K --> W[Workers API / Hono]
  W --> KV[Cloudflare KV]
  B --> F[本地明文或加密文件]
  B --> K
```

  层     选型
  ------ -----------------------------------------------------------
  前端   沿用上游 Next.js / React / TypeScript，实际版本以审查为准
  UI     原有组件、主题、图标、国际化，不额外引入 UI 框架
  API    Workers + Hono + Zod
  存储   KV；IndexedDB 密文缓存及离线操作队列
  加密   优先复用上游；独立保险库使用经过审查的 libsodium 实现
  测试   Vitest、Playwright、Workers 本地测试工具
  构建   上游包管理器及锁文件、Wrangler、GitHub Actions

前端静态资源和 API 同域部署。Ente 请求优先客户端直连。若 CORS 阻塞，先验证官方支持方式；确需代理时仅允许管理员配置的 HTTPS 源和明确的 API 路径，禁止任意 URL、任意重定向和敏感日志。代理接触认证令牌的风险须明确记录。

## 4. 功能范围与优先级

  功能                              优先级
  --------------------------------- ------------------------
  官方 Web UI 移植、Workers 部署    P0
  Ente 登录、同步读取、客户端解密   P0
  Ente 全量及选择性明文导出         P0
  独立密码加密备份、离线恢复        P0
  KV 独立保险库、OTP 增删改查       P0
  Ente 到 KV 迁移与加密备份         P0
  多数据源管理、搜索、标签、置顶    P0
  PWA、密文缓存、基础离线访问       P0
  自托管 Ente 地址配置              P0（协议验证后启用）
  Ente 双向同步                     P1（兼容性验证后启用）
  自动加密备份、历史管理            P1
  Passkey 本地登录、更多导入格式    P2

P0 是正式版验收范围；Ente 写入未通过验证时必须保持只读，不阻碍读取及导出。不得将未实现功能标为可用。

## 5. 数据源与统一模型

数据源分别拥有独立身份、会话、密钥和状态。支持同时绑定多个 Ente 账号和 KV 保险库；支持筛选、默认写入目标、复制、迁移。默认不自动合并或删除源数据。

``` ts
type ProviderType = 'kv' | 'ente-cloud' | 'ente-selfhosted';
interface OTPEntry {
  id: string; providerId: string;
  type: 'totp' | 'hotp' | 'steam';
  issuer: string; account: string; secret: string;
  algorithm: 'SHA1' | 'SHA256' | 'SHA512';
  digits: number; period?: number; counter?: number;
  tags: string[]; notes?: string; pinned: boolean;
  icon?: string; createdAt: number; updatedAt: number;
  revision: string;
}
interface ProviderCapabilities {
  read: boolean; write: boolean; delete: boolean;
  sync: boolean; offline: boolean; backup: boolean;
}
interface AuthProvider {
  readonly id: string;
  readonly type: ProviderType;
  readonly capabilities: ProviderCapabilities;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  listEntries(): Promise<OTPEntry[]>;
  createEntry(entry: OTPEntry): Promise<void>;
  updateEntry(entry: OTPEntry): Promise<void>;
  deleteEntry(id: string): Promise<void>;
  sync(): Promise<void>;
}
```

以上为内部目标接口，不是 Ente 官方协议。明文模型仅用于已解锁客户端内存。保留上游未知字段或明确报告不可转换字段，避免无声丢失数据。数据源移除仅解除本地绑定，远端删除必须独立确认。

## 6. UI 与交互

直接参考并复用官方 Web Auth 界面。保留验证码卡片、字体、圆角、倒计时、复制交互、深浅色主题及响应式布局。新增功能沿用上游设计语言。

  页面         功能
  ------------ --------------------------------------------
  欢迎页       登录 Ente / 创建 KV 保险库 / 恢复备份
  登录页       Ente 官方认证、独立访问认证
  主页面       验证码、搜索、来源筛选、置顶、标签
  添加编辑     二维码扫描、手动输入、批量导入、目标数据源
  数据源       绑定、解锁、同步状态、导出、迁移、解除绑定
  导出备份     范围、格式、明文或加密、下载、KV 备份
  安全设置     自动锁定、恢复密钥、密码修改、会话退出
  外观与关于   深浅色、简中/繁中/英文、版本、版权

禁止第三方统计和远程账号图标查询；优先本地图标。只读数据源禁用编辑删除按钮并解释原因。同步失败保留本地操作并显示状态。提供键盘操作、可访问标签及移动端适配。

## 7. OTP 核心

支持 RFC 6238 TOTP、RFC 4226 HOTP、SHA1/256/512、6/8 位及合法自定义周期。Steam 类型在上游兼容验证后启用。严格验证 Base32、URI、算法、位数、周期和计数器。使用 RFC 测试向量验证。

验证码计算及倒计时不访问网络。HOTP 计数器需要持久化；纯 KV 模式仅支持明确的单写入设备使用约定，不能宣称跨设备原子计数。无法保证单写入时禁止并发 HOTP 递增。导出必须保留 HOTP counter。

## 8. Ente 登录、解密与完整导出（P0）

### 8.1 认证与读取

1.  用户选择官方或管理员允许的自托管 Ente 服务。
2.  使用已验证的官方认证流程完成邮箱、密码及必要二次验证。
3.  在浏览器使用上游密钥派生和解密实现解锁 Auth 数据。
4.  完整拉取所有分页，处理删除标记，验证每条记录的完整性。
5.  展示已同步数量、失败数量、最后同步时间和数据源状态。
6.  登录 Ente 即可访问导出功能，不依赖 KV 初始化。

认证令牌不得进入 URL、日志或明文持久化缓存。默认仅内存保存；若需要持久会话，采用经过审查的加密封装。官方 Passkey 自定义域名兼容性是待验证事项，不得通过降级安全策略解决。

### 8.2 导出范围和格式

  格式              要求
  ----------------- ------------------------------------------------------
  Ente 官方文本     按实际源码格式实现，必须通过官方客户端重新导入测试
  通用 JSON         完整字段、schemaVersion、来源、导出时间
  OTPAuth URI TXT   每行一个 URI，保留算法、位数、周期或 counter
  CSV               明确列定义，防止表格公式注入；报告格式无法承载的字段
  独立加密备份      版本化容器，支持离线恢复，不依赖 Ente

支持全部、勾选条目、按标签筛选。导出的是 OTP Secret 和生成参数，不是当前动态验证码。全量导出必须确认同步完整；部分失败时禁止标记为完整备份，允许用户明确选择部分导出并附失败清单（不含秘密）。

### 8.3 明文导出流程

-   用户主动选择明文格式，显示条目数和最后同步时间。
-   提示文件包含可复制二次验证能力的原始密钥，要求重新解锁或近期认证及确认。
-   在浏览器内完成序列化，使用 Blob 下载；不得上传至 Worker、KV 或第三方。
-   下载后撤销 Object URL，清理临时状态；不承诺 JavaScript 内存可被可靠物理擦除。
-   文件名使用时间戳，不默认暴露邮箱。禁止自动明文备份。

``` json
{
  "schemaVersion": 1,
  "source": "ente-auth",
  "exportedAt": "2026-12-21T12:00:00Z",
  "entries": [{
    "type": "totp", "issuer": "Example", "account": "demo@example.invalid",
    "secret": "EXAMPLE_PLACEHOLDER", "algorithm": "SHA1",
    "digits": 6, "period": 30, "tags": [], "notes": "", "pinned": false
  }]
}
```

示例密钥为占位符，不是有效 OTP 密钥。该 JSON 为本项目格式，不声称与官方格式一致。

### 8.4 独立加密备份

浏览器解密 Ente 数据后，使用用户独立备份密码派生密钥，重新加密完整备份。采用 Argon2id 和 XChaCha20-Poly1305，随机 salt、nonce，认证容器头部。容器包含版本、KDF 参数、salt、nonce、密文；限制导入 KDF 参数和文件大小，防止资源耗尽。禁止自行设计密码学原语。

支持下载 `.authbackup`（暂定扩展名），以及上传密文至 KV。备份密码与 Ente 密码独立；无需 Ente 账号、网络或原设备即可恢复。提供恢复预览、完整性验证、重复处理和目标选择。错误密码或损坏文件不得修改现有数据。

### 8.5 KV 备份与迁移

-   备份：Ente 为主数据源，KV 保存独立加密快照；不自动反向覆盖。
-   迁移：解密 Ente 条目，以目标保险库密钥重新加密，生成新 ID 并保留来源映射。
-   迁移默认复制，验证目标条目数量及 OTP 参数后报告结果；不删除 Ente 原始数据。
-   自动备份属于 P1，仅在客户端已解锁且具备备份密钥时执行；纯 Workers 定时任务无法在零知识前提下独立解密 Ente 数据。

## 9. 独立保险库认证与加密

默认单用户，公开注册关闭。推荐 Cloudflare Access 作为可选访问层；内置认证使用独立访问密码与保险库密码，避免将解密密码发送到服务器。访问密码使用成熟密码哈希实现，参数必须符合 Workers CPU/内存限制并经测试；不得用快速哈希直接存储密码。

会话采用签名、短有效期 HttpOnly/Secure/SameSite Cookie，CSRF 校验、Origin 校验和登录限流。纯 KV 无法保证即时全局撤销或严格分布式限流，使用短会话、边缘限流（可用时）和明确的风险说明。初始化使用部署 Secret，建议管理员先通过 CLI 完成或在单一受控环境初始化；KV 不具备原子首次注册能力，不开放竞争式公共初始化。

保险库加密：浏览器 Argon2id 派生 KEK，随机 256-bit Vault Master Key 由 KEK 封装；条目使用 XChaCha20-Poly1305 独立 nonce 加密，AAD 绑定 vault ID、entry ID、revision、schemaVersion。密码修改仅重新封装主密钥。恢复密钥独立生成并由用户保管。无密码及恢复密钥时无法恢复。

IndexedDB 仅保存密文、必要元数据及加密操作队列。锁定清除明文应用状态，离线解锁必须验证密钥。PWA Service Worker 不缓存认证 API 响应或明文导出。

## 10. KV 存储与同步

唯一必需 Namespace：`AUTH_KV`。

``` text
system:config
user:{uid}:credentials
user:{uid}:vault:{vid}:key-envelope:{version}
vault:{vid}:op:{operationId}
vault:{vid}:snapshot:{snapshotId}
provider:{uid}:{providerId}:config
backup:{vid}:{backupId}:manifest
backup:{vid}:{backupId}:chunk:{index}
```

使用随机不透明 ID，不在 Key 或 metadata 中保存邮箱、服务名、标签或 OTP Secret。配置中的敏感信息须加密。服务端校验用户与保险库归属，不能信任客户端传入的 UID。

### 10.1 一致性设计

KV 最终一致，同 Key 写入有频率限制，不能依赖 CAS 或事务。采用不可变操作记录，每个操作包含唯一 ID、条目 ID、父版本、密文和操作类型。客户端按版本图合并，保留冲突分支和删除标记。重复提交同一操作 ID 必须保持幂等；重试不生成新的逻辑操作。

同步拉取使用分页、重叠扫描与本地去重；禁止只用时间戳高水位跳过迟到操作。定期完整对账。删除与编辑冲突需要显式解决，禁止静默复活或覆盖。快照只作为加速，P0 不自动清理可能尚未被其他设备观察到的操作；历史压缩须有独立安全设计。同步状态区分本地待提交、服务端接受、远端可见。

同步触发：启动、恢复前台、重连、用户编辑、手动刷新、低频前台轮询。退避重试，尊重 429。每次验证码刷新不得触发同步。

若需要严格多设备事务或原子 HOTP 计数，必须另行批准 Durable Objects 协调层；默认不引入。

## 11. Workers API

以下为项目自有 API，不是 Ente API。统一前缀 `/api/v1`。

  方法         路径             用途
  ------------ ---------------- ----------------------
  GET          /health          健康检查，无敏感信息
  GET          /config          公共配置及能力
  POST         /setup           受保护初始化
  POST         /auth/login      独立访问认证
  POST         /auth/logout     退出
  GET          /auth/session    会话检查
  POST         /auth/password   修改访问密码
  GET          /vault           密钥封装及元数据
  PUT          /vault           更新密钥封装
  POST         /sync/push       批量提交密文操作
  GET          /sync/pull       分页拉取密文操作
  GET/POST     /providers       数据源配置
  DELETE       /providers/:id   移除绑定
  GET/POST     /backups         备份列表及上传
  GET/DELETE   /backups/:id     下载及删除备份

统一错误结构：`{ "success": false, "error": { "code": "INVALID_REQUEST", "message": "Invalid request" } }`。使用 400/401/403/404/409/413/429/503 等合理状态码。409 仅用于已检测冲突，不代表全局原子检查。认证、保险库和备份响应设置 `Cache-Control: no-store`。限制请求大小、批量条数及分页上限。禁止记录请求正文、Cookie、Authorization 和解密数据。

## 12. 目录结构

``` text
web/                         # 尽量保留上游 workspace
  apps/auth/                 # 官方 Web UI 及新增页面
  apps/worker/src/           # Hono routes / auth / storage
  packages/
    provider-core/
    provider-ente/
    provider-kv/
    vault-crypto/
    sync/
    backup/                  # export/import/restore/formats
    otp/                     # 优先复用已有模块
  wrangler.jsonc
  package.json
  tests/                     # unit/integration/e2e/compatibility
.github/workflows/
docs/                        # architecture/security/api/deployment/upstream-audit
LICENSE
NOTICE
SECURITY.md
CHANGELOG.md
README.md
DEVELOPMENT.md
```

目录为目标结构；不得为了匹配示例而大规模重构上游共享包。

## 13. 部署

以下为 `web/wrangler.jsonc` 示例，兼容日期及构建输出须在 Phase 0 验证。

``` jsonc
{
  "name": "auth-workers",
  "main": "apps/worker/src/index.ts",
  "compatibility_date": "2026-12-21",
  "assets": {
    "directory": "./apps/auth/out",
    "binding": "ASSETS",
    "run_worker_first": ["/api/*"]
  },
  "kv_namespaces": [{ "binding": "AUTH_KV", "id": "REPLACE_WITH_KV_ID" }],
  "vars": { "APP_NAME": "Auth Workers", "ALLOW_REGISTRATION": "false" },
  "observability": { "enabled": false }
}
```

Secrets：`SESSION_SECRET`、`SETUP_TOKEN`（初始化后移除）。可选配置：`DEFAULT_LOCALE`、`ENTE_API_URL`、允许的自托管域名。禁止将保险库密钥放入环境变量。

``` bash
cd web
corepack enable
# 使用上游锁文件对应的包管理器，以下为 Yarn 示例
yarn install --immutable
npx wrangler kv namespace create AUTH_KV
# 将返回的 namespace ID 写入部署配置
npx wrangler secret put SESSION_SECRET
npx wrangler secret put SETUP_TOKEN
yarn build
npx wrangler deploy
```

实际脚本须在仓库实现并测试；构建命令可能需要限定 workspace。提供 Cloudflare Deploy Button、CLI 部署及升级说明。预览和生产使用不同 KV，禁止测试污染生产数据。

## 14. 成本与容量

目标个人使用 USD 0/月（CNY 0/月），不含域名等可选费用。规划基线：KV 免费存储 1 GB、每日读取 100,000、写入 1,000、列表 1,000；上线前重新核查 [KV limits](https://developers.cloudflare.com/kv/platform/limits/) 和 [pricing](https://developers.cloudflare.com/kv/platform/pricing/)。

示例：200 条记录 × 3 台设备 × 每日 10 次全量读取 = 6,000 次条目读取，未计认证、列表和历史操作。采用增量同步降低消耗。备份限制大小和保留数量，超额时提示并保留本地未提交数据。免费运行不是保证。

## 15. 安全威胁模型

  风险              控制
  ----------------- -----------------------------------------------
  KV 泄露           客户端 AEAD、独立密钥、强 KDF
  XSS / 恶意前端    严格 CSP、禁止不可信 HTML、依赖锁定、构建审计
  越权 / CSRF       服务端归属校验、Origin/CSRF、短会话
  明文导出泄露      显式确认、本地生成、默认推荐加密备份
  SSRF / 令牌泄露   固定允许源、路径限制、禁止任意重定向
  回滚或删除密文    版本对账、独立备份、异常提示
  同步覆盖          不可变操作、冲突保留、禁止静默覆盖
  供应链攻击        锁文件、依赖审计、受保护发布分支

E2EE 不防御恶意部署者篡改前端、已解锁终端被攻陷或用户主动泄露明文。AEAD 不单独保证防回滚或可用性。浏览器内存清理为尽力而为。正式版前进行独立安全审查；未审查版本标记实验性，不推荐保存唯一一份真实 OTP 数据。

## 16. 测试与验收

-   [ ] 原版 UI 构建与 Workers 部署成功，无 Docker/D1/R2 必需依赖。
-   [ ] Ente 测试账号完成认证及二次验证，所有分页读取正确。
-   [ ] 与官方客户端比较 TOTP、HOTP 参数和解密结果。
-   [ ] 不初始化 KV 保险库也能登录 Ente 并完整明文导出。
-   [ ] 官方格式往返导入；JSON/URI/CSV 字段丢失有明确报告。
-   [ ] 加密备份可在全新浏览器、无 Ente 账号及离线条件下恢复。
-   [ ] 错误密码、篡改密文、超大文件、恶意 KDF 参数均安全失败。
-   [ ] Ente 到 KV 迁移后验证码一致，源数据不被修改。
-   [ ] KV、网络请求、日志、缓存无明文 OTP 或主密钥。
-   [ ] 跨账号越权、CSRF、XSS、代理 SSRF、初始化竞争测试。
-   [ ] 模拟 KV 延迟、重复提交、离线重连、删除编辑冲突及迟到操作。
-   [ ] Safari/Firefox/Chrome/Edge 和移动端测试，键盘及主题可用。
-   [ ] 免费环境资源消耗测试，超限时不丢失待提交操作。
-   [ ] Ente 双向写入单独验收：官方客户端新增/编辑/删除互操作；失败则保持禁用。

CI 执行 lint、typecheck、unit、integration、build、e2e、依赖审计。测试使用虚构密钥及专用账号，禁止提交真实 OTP 数据。

## 17. 里程碑

  阶段      交付                                估算开发日
  --------- ----------------------------------- ------------
  Phase 0   上游审查、构建、认证与协议验证      2--4
  v0.1      官方 UI 移植、Workers、Ente 只读    3--5
  v0.2      Ente 明文导出、独立加密备份与恢复   4--7
  v0.3      KV 保险库、CRUD、迁移、同步冲突     6--10
  v0.4      多数据源、PWA、国际化、部署体验     4--7
  v1.0      安全审查、验收、文档、正式发布      5--10
  v1.1+     Ente 双向同步、自动备份、Passkey    待验证

估算为 24--43 个开发日，不含外部安全审计等待或协议阻塞。P0 未验收不得发布稳定版。

## 18. 上游维护与许可证

保留 Git 历史，配置 upstream，记录基线 SHA。新增逻辑集中在 Provider、KV、Backup、Worker 模块；上游更新先进入独立分支并执行兼容回归。项目拟采用 AGPL-3.0，实际以固定版本各模块许可证审查为准。保留版权、NOTICE、修改记录及对应源码提供方式。采用独立品牌，不暗示 Ente 官方运营。

## 19. Codex / 开发代理执行规范

1.  将本文作为需求基线，先审查真实上游代码并输出审查报告，不直接假设接口存在。
2.  以最小改动复用官方 UI、框架、认证和加密实现；未经批准不重写整套前端。
3.  先完成 Workers 静态部署及 Ente 只读解密，再实现导出与独立备份，随后实现 KV 保险库及迁移。
4.  每阶段提交可运行代码、测试、文档和变更说明。失败测试不得隐藏。
5.  明文 OTP 不得发送到服务端；不得绕过官方认证；不得自行发明加密原语。
6.  纯 KV 是硬性默认约束。需要其他持久化服务时先提交 ADR 并等待批准。
7.  对未知 API、字段、许可证、部署限制和安全问题记录阻塞，不使用虚构实现填充。
8.  完成所有 P0 验收后再发布 v1.0。未验证的 P1 功能保持关闭。

## 20. 参考与待确认事项

-   Ente 官网：https://ente.com/auth/
-   上游仓库：https://github.com/ente-io/ente
-   Cloudflare Workers：https://developers.cloudflare.com/workers/
-   KV：https://developers.cloudflare.com/kv/
-   RFC 6238：https://www.rfc-editor.org/rfc/rfc6238
-   RFC 4226：https://www.rfc-editor.org/rfc/rfc4226

本规范沿用此前讨论的 Next.js、Hono、单用户默认及独立加密方案，均为待验证设计决策。尚未进行最新上游源码逐文件审计、真实账号测试、Cloudflare 部署或安全审计。Ente 官方导出格式、Passkey 跨域认证、双向同步和实际共享包路径必须通过 Phase 0 确认。项目名称、Logo 及正式版本号待定。
