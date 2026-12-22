# onme 数据健康 dry-run

功能提交 `2c07c77`，基线 `545f911dfd`，功能分支 `feat/data-health-dryrun`。

打开 onme 的「数据源」页，滑到底部，选择「数据健康 → 检查」。先查看 KV 和各 Ente 账号的汇总，再按重复组查看建议。点击「下载」可在本地保存 JSON。页面和清单均为只读检查结果。

## 盘点与变更

| 文件 | 用途 |
| --- | --- |
| `sync/data-health.ts` | 复用同步指纹，计算汇总、建议和各账号交叉表 |
| `sync/ente-read.ts`、`sync/ente.ts` | 抽出原有 Ente GET 和解码逻辑，供同步和只读检查共用 |
| `services/remote.ts`、`sync/diff.ts`、`sync/pull.ts`、`sync/engine.ts` | 透传 Ente 实体创建时间 |
| `vault/vault-session.ts`、`vault/ente-sessions.ts` | 从已打开的保险库读取 KV 全量存储行，读取并解密各绑定的会话后独立拉取 |
| `DataSourcesPage.tsx`、`DataHealthSection.tsx`、`i18n/{enUS,zhCN,zhTW}.ts` | 数据源页底部的三语检查区块与本地 JSON 下载 |
| `tests/data-health.test.ts`、`tests/vault-session.test.ts` | 合成分组、建议、跨账号比较、来源失败与 GET 请求检查 |

旧报告的 211/152 指 211 条 KV 存储行，其中 152 条在回收站。检查沿用 `getSyncEntries()`，包含回收站、副本和历史存储行。读取 Ente 采用已有的 GET key、分页 GET diff 与解码。检查入口独立于会话恢复和同步调度，无写请求，无历史记录写入。报告只输出账号标签、来源、计数、截短的行 ID、时间和状态等清单字段。

## 分组与建议

- KV 按指纹汇总所有来源的存储行，组内保留顺序为已有 Ente 映射、更新较晚、非回收站、创建较早，最后按 ID 稳定排序。被副本引用或持有 retired link 的行标为人工复核。多余数按每个重复组的行数减一计算。
- Ente 按账号独立分组。创建时间齐全时建议保留最早的实体。缺少任一创建时间的组标为人工复核。总数含可见的回收站行和无法解码的实体，已永久删除的 tombstone 不计入。解码不完整时显示部分结果与无法读取数。
- 交叉表按每个 Ente 账号分别计算，以该账号与 KV 全量存储行共有的指纹为范围。四个类别为 KV 多对一、Ente 多对一、两边都多和一一对应。会话过期、未绑定或读取失败的来源单独显示状态。

## 验证

- Auth 全量 179/180 通过。唯一失败为已知的 `extension-cache.test.ts` 缓存更新用例。本地 Vitest 使用临时配置解析 Auth 的 `@/` 别名。
- 拉取最新集成支并执行 rebase 后，相关四套测试 28/28 通过。
- Auth 和 Worker TypeScript 检查均通过。Worker 测试 56/56。生产 Web Auth webpack 构建和静态导出成功。
- 两种视口均验证无横向溢出，且下载 JSON 通过字段检查。合成截图见 [桌面](data-health-shots/desktop.png) 与 [手机](data-health-shots/mobile.png)。

## 部署

- 功能合并提交 `05c91fb05b9bf132a5dc9c03ee4109fba331fdd3`，部署标签 `deploy-20261222-26`。
- GitHub Actions 部署成功（含 Web Auth 构建、静态导出检查和 Worker 测试）。[Run 51052573239](https://github.com/chuyiyue/AuthWorkers/actions/runs/51052573239)
- 部署后请求 `https://auth.oonn.me/` 与 `https://auth.oonn.me/api/v1/health` 均返回 HTTP 200，health 响应确认正常。
- 使用合成数据完成验证。真实账号的 KV / Ente 数字由用户在自己的登录态点击检查后确认。
