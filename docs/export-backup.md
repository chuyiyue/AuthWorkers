# 导出与离线恢复

导出核心接收调用方选择的条目。默认全量选择应来自完整的 KV 快照，包含关闭 Ente 同步及回收站中的条目。调用方负责快照完整性、确认、文件下载及实际恢复写入。明文、密码和解密密钥都在客户端处理。文件解密及导入预览可以离线运行。

## 明文格式

| 格式 | 内容 |
| --- | --- |
| Ente TXT | 每行一个 OTPAuth URI，最后一行带 LF，无注释头。算法名去掉 `Algorithm.` 前缀，逗号以百分号编码。若记录有 `trashedAt`，映射到 Ente `codeDisplay.trashed`。 |
| OTPAuth TXT | 每行一个 URI，包含标签、密钥、算法、位数、周期以及 HOTP 计数器。格式化器也保留可表示的 URI 扩展和展示字段。 |
| JSON | `format: "auth-workers-export"`、`version: 1`、ISO UTC `exportedAt`，以及完整 `entries` 数组。可选字段缺省时省略。 |
| CSV | 固定列顺序见下。记录用 CRLF 分隔，按 RFC 4180 引用逗号、引号或换行并双写内嵌引号。数组和对象用 JSON 表示，缺省字段为空单元格，显式 null 写为 `null`。 |

CSV 列为 `issuer,account,secret,type,digits,period,algorithm,counter,tags,pinned,note,createdAt,updatedAt,id,syncWithEnte,trashedAt,enteEntityId,syncState,lastSyncedAt,origin,syncBase,enteDetach,enteTombstone,extra,sourceId,syncTargetSourceId,retiredEnteLinks,syncCopyOf`。对易被电子表格解释成公式的文本和已有前导单引号的文本加单引号。需要完整保留元数据时使用 JSON 或独立备份。URI 无法完整承载 KV ID、同步映射和时间戳。

明文文件含原始 OTP 密钥，可用于生成验证码。线 B 在下载前使用 `plaintextWarningKey` 显示本地化提示并要求明确确认。文件系统、下载历史、剪贴板和第三方同步目录由用户和客户端环境控制。

## 独立备份 v1

文件扩展名为 `.authbackup`。JSON 信封字段如下。

- `format` 固定为 `auth-workers-backup`，`version` 为 1。
- `kdf` 含 `algorithm: "argon2id"`、以字节计的 `memLimit`、`opsLimit`、随机 16 字节 `salt`。写入使用 64 MiB 和 3 次，读取允许 32–64 MiB（1024 字节对齐）及 2–4 次。
- `cipher` 含 `algorithm: "xchacha20-poly1305-ietf"` 和随机 24 字节 `nonce`。顶层 `ciphertext` 内含 16 字节认证标签。二进制字段采用带填充的标准 Base64。
- AEAD 认证数据是 UTF-8 的紧凑 JSON 数组 `[format,version,kdf.algorithm,kdf.opsLimit,kdf.memLimit,kdf.salt,cipher.algorithm]`。nonce 参与 AEAD 校验。
- 加密内容是 UTF-8 JSON，包含 `schemaVersion: 1`、ISO UTC `exportedAt` 和原始 `entries`。文件上限为 16 MiB，明文上限为 12 MiB 减去 1024 字节。

备份密码独立于管理员密码。遗失备份密码会失去解密能力。实现尽力清除临时字节数组。JavaScript 字符串、浏览器进程和已解锁终端仍属于安全边界。

## 导入计划

`buildImportPlan` 先按 sourceId 分区，再以去首尾空白、折叠内部空白和小写形式比较 issuer 和 account。Base32 规范化后密钥相同的条目归为重复。非法条目按输入行索引和原因展示。相同标识的不同密钥归为冲突，输入内的冲突也会归类。

`applyImportPlan` 生成创建或更新意图。skip 保留第一条新增及原有条目。overwrite 对唯一目标使用最后一条不同的冲突记录，对同一标识存在多个现有目标的冲突不生成写入。更新保留目标 KV ID。新增条目的 id 用于预览，实际写入由 vault-session 在相应 sourceId 分区分配新 ID。写入前应针对最新快照重新确认计划，并由线 B 决定何时触发同步。

## Ente v1 加密 JSON

容器遵循移动端 `models/export/ente.dart`，调用链见 `ui/settings/data/export_widget.dart`。字段为 `version`、`kdfParams`（`memLimit`、`opsLimit`、`salt`）、`encryptedData` 和 `encryptionNonce`。后者是 24 字节的 libsodium secretstream header。明文采用 Ente TXT 的 UTF-8 编码。复用 Ente Web 的单消息 secretstream blob 和 Argon2id。浏览器读取限制为 256 MiB 内存以及 4 GiB 的内存字节数与操作次数乘积，较旧的高内存备份可能超界。

`enteOfficialExport` 保持关闭，等待使用 Ente 测试账号验证移动端导入和导出两个方向，并检查 Steam、HOTP、回收站及全量覆盖。源码依据为 [固定版本 Ente](https://github.com/ente-io/ente/tree/d4ebed04f433f44f32a8825531ff7078f348a455)。

## 备份范围与恢复格式

- `createScopedBackup(entries, scope, options, now?)` 接收完整的 KV 与 Ente 快照。默认选择全部时传 `{ kind: "all" }`。按源筛选时传 `{ kind: "sources", sourceIds }`，其中 `kv` 表示 KV 本地分区，Ente 账户使用 KV 线分配的 v4 UUID。旧条目缺省为 `kv`。以存储分区选择条目，保留回收站及禁用同步的条目。
- JSON、CSV 与 `.authbackup` 在各条目中保存 `sourceId` 与同步链接。Ente 文本、OTPAuth 文本和 Ente 加密 JSON 使用可移植 URI，跨源导出需显式确认分区信息丢失。明文格式需要 `acknowledgePlaintext: true`。
- `previewRestore(content, existing, options?)` 按内容识别格式，接受 OTPAuth 多行粘贴。官方文本与一般 OTPAuth 文本采用同一识别路径。加密文件需要备份密码，缺少密码时抛出 `RestorePasswordRequired`。可移植格式导入到所选的 `destinationSourceId`，缺省为 `kv`。旧 CSV 列也可读取。
- 预览结果包含重复、无效行、冲突及新增记录。可传入 `overwriteIndices` 给 `applyImportPlan` 以按原始输入行选定覆盖项。提交前检查源分区已存在。迁移到新保险库时，先确认分区 ID 与对应账户的映射，再通过 vault-session 写入。导入文件中的同步 ID 需要与目标账户核对。
- Aegis 明文 vault 的 TOTP、HOTP 和 Steam，以及 2FAS schema 4 明文的兼容 OTP，按上游结构读取，列为实验性。验证限于合成夹具。图标、组及加密 Aegis 和 2FAS 文件超出当前兼容范围。[Aegis 格式](https://github.com/beemdevelopment/Aegis/blob/master/docs/vault.md) · [2FAS v4 容器](https://github.com/twofas/2fas-android/blob/e97f1a1040eafaed6d5284d54d33403dff215886/data/services/src/main/java/com/twofasapp/data/services/domain/BackupContent.kt) · [2FAS OTP 字段](https://github.com/twofas/2fas-android/blob/e97f1a1040eafaed6d5284d54d33403dff215886/data/services/src/main/java/com/twofasapp/data/services/domain/BackupService.kt)

## 手动 WebDAV

传入 HTTPS collection URL、用户名和密码作为 `WebDavTarget`。上传使用 `uploadWebDavBackup(target, file)`，返回文件名。文件名含来源、格式、UTC 日期时间及随机后缀。恢复输入该文件名并调用 `downloadWebDavBackup` 和 `previewRestore`，以便在提示密码后用同一份下载内容重新预览。已有密码时也可调用 `previewWebDavRestore`。

客户端在请求期间持有 WebDAV 密码，使用 HTTP Basic 经 TLS 直接发送给所配置的服务器。没有 KV 或本地持久化，刷新后需要重新输入。备份解密密码与 WebDAV 密码分开，解密密码留在客户端。明文文件的 OTP 密钥会随 PUT 发送给 WebDAV，目标管理员和能读取该文件的人可以生成验证码。即使使用加密文件，目标仍可看到来源标识、格式和日期。

每次请求限时 10 秒。408、500、502、503、504 最多尝试三次，间隔 500 毫秒与 1 秒。认证错误、限流、可见的 Retry-After、超时、网络失败和重定向会停止。PUT 带 `If-None-Match: *`，由符合规范的服务器拒绝覆盖。上传超时或返回 412 时先核对远端文件。下载同时检查 Content-Length 和实际字节数，最大 16 MiB。

Folder DAV 的 collection URL 为 `https://box.oonn.me/dav`，核心使用服务器声明支持的 Basic、GET 和 PUT。浏览器跨源访问需要目标允许应用源、GET、PUT、OPTIONS，以及 Authorization、Content-Type、If-None-Match 请求头。若要让客户端读取 Retry-After，需要通过 CORS 暴露该响应头。现网未认证预检返回 HTTP 200，但缺少 CORS 许可，因此当前浏览器直连仍需配置 Folder 端的 CORS 或受信任的同源网关。上线前需要用专用测试账户验证真实上传和恢复。
