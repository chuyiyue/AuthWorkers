# KV 与 Ente 多账户同步

KV 与 Ente Cloud 是对等、独立的存储。KV 按账户来源保存已同步的 Ente 验证码完整备份副本，Ente 服务或账户不可用时，KV 副本仍可独立生成验证码。本地添加的验证码存入 KV，可以选择同步到 Ente。

每个绑定的 Ente 账户由调用方分配一个稳定 UUID。同一账户重新授权时复用原 ID，切换账户时使用另一 ID。调用方完成 Ente 登录和二次验证，确保会话属于该来源，然后保存已验证的绑定。

## Ente 会话恢复

每个来源的会话同步默认开启。浏览器使用保险库主密钥和 XChaCha20-Poly1305 加密已验证的 token 与 Ente master key，AAD 绑定用途、保险库 ID、来源 ID 和版本。Worker 按来源只保存密文或禁用标记。关闭时，该来源的会话密文保存于当前浏览器的 localStorage，云端密文被替换为禁用标记。清理浏览器数据会移除本机副本，同源脚本仍可在保险库解锁后访问应用会话。

解锁启动逐来源恢复与同步。页面可等待 `waitForEnteRestoration()`，并按来源处理 `restored`、`expired`、`revoked`、`never-bound` 或 `error`。已知期限过期或 Ente 返回 401 时提示重新绑定。解绑删除该来源的会话密文，管理员退出清理云端同步会话及当前浏览器的本机会话密文。锁定中止内存中的同步会话。已备份的验证码继续保存在 KV 中。KV 跨地区的读取传播和并发限制同样适用。

## 来源与存储

`VaultProvider` 包含 `id`、`type`（`kv` / `ente`）、`displayName`、`note?`、`icon?`、`syncStatus` 和 `lastSyncedAt?`。Worker 在 vault meta 存储来源目录和可编辑标签，标签可被 Worker 读取。图标字段存图标标识，账户同步状态和时间在解锁会话的内存中更新。

`sourceId` 是固定的存储来源。既有 KV 条目及旧索引原地保留，解密缺字段的 v1 条目时补 `sourceId: "kv"`。从 Ente 导入的条目放在对应 `vault:source:{sourceId}:index` 和 `vault:source:{sourceId}:entry:{id}`。Worker 根据 `?sourceId=` 直读索引和密文，省略参数走原 KV 分区。Worker 的版本检查沿用线 A，Cloudflare KV 的跨 isolate 并发限制同样适用。新增来源通过 `PATCH /api/v1/vault/sources` 注册，根快照返回目录。快照的索引和计数属于所请求分区。解锁时加载目录中的各分区，并校验密文中的来源。

`syncTargetSourceId` 是可改的 Ente 同步目标，修改它时存储来源保持原值。新建 KV 和 Ente 导入条目默认 `syncWithEnte: true`，以便选择目标后完整同步。未指定账户的 KV 条目保持待同步。实体匹配使用目标账户与 `enteEntityId`，同名 OTP 跨来源独立存在。备份快照提供 `sources: {id, displayName}[]` 和带 `sourceId` 的 `entries`。快照在解锁会话中含明文，导出线负责其封装。

## 同步、冲突与回收站

`updatedAt` 为 KV 条目内容时间，Worker revision 用于并发检查，Ente diff 的微秒 `updatedAt` 为远端版本。引擎记录最后共同基线并比较两端各自的版本，单边前进时传播该侧变更。两边都改、远端不可用、缺少基线或版本倒退时生成冲突项。可用选项由冲突项提供，通常为保留 KV、保留 Ente、两份都留。保留两份时创建一份 KV 本地副本并将远端版本拉到原映射。日志包含条目 ID、时间、动作与结果，在内存中返回，不含 OTP、URI 或密钥。

关闭开关后，已映射条目需要确认 Ente 侧保留或移入回收站。更换目标后，旧映射独立保留，运行旧账户同步时返回 `targetChangeConfirmations`，确认前不发远端动作。保留的映射也用于阻止旧实体再次导入。已确认的旧账户移回收站在版本变化时暂停并重新提示，用户可改为保留。

`trashEntry` 和兼容入口 `deleteEntry` 更新 `trashedAt`，`restoreEntry` 清除它。Ente 软删除和恢复使用加密 OTP URI 的 `codeDisplay.trashed`，走实体更新。远端硬删除 diff 作为 tombstone 进入 KV 回收站，已有的硬删除映射禁止原位恢复。只有 `purgeEntry` 发 Worker DELETE。远端实体仍存在或有旧映射时，限制清除以免丢失映射后重新导入。

## Ente 契约与验收

读取复用 Web Auth 的 `/authenticator/key` 与 `/authenticator/entity/diff`，沿用上游会话验证。写入载荷沿用上游实体 POST/PUT 的 `encryptedData`、`header` 和更新时的 `id`。上游更新返回空响应，未来接入写传输时需读取 diff 确认版本。上游 DELETE 产生永久 tombstone，软删除不会调用该接口。

生产入口的 `enteWrite` 和 `enteDelete` 都关闭，且未注册远端写传输。合成夹具覆盖双向规划和模拟写入，真实 Ente 写入和删除未实测。实际双向验收等待专用 Ente 测试账号和完成二次验证的测试会话。届时仍需验证远端并发、请求重试和写后版本确认。
