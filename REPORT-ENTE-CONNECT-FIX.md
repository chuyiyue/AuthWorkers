# onme Ente Auth 同步修复

## 诊断

- 原数据源卡片把同步引擎的所有失败和会话恢复异常都显示为「无法连接服务器」。Ente HTTP 错误、密钥或条目解密失败、无效响应和保险库操作异常都可能产生该提示。仅凭截图无法确认真实账号触发了哪种错误。
- 官方生产 API 对 `https://auth.oonn.me` 的密钥预检返回 HTTP 200 并允许 GET、`X-Auth-Token` 和客户端标识头。带同一 Origin 的 `/ping` 返回 200，密钥和 diff 在无会话时均返回 401，三个响应均带匹配的 CORS 头。部署构建未设置 `NEXT_PUBLIC_ENTE_ENDPOINT`。默认地址为 `https://api.ente.com`，上游通用地址解析还允许浏览器保存的自定义地址。
- 核对本机 Ente 上游 `d4ebed0` 的 Web Auth `services/remote.ts` 和 Museum 路由。读取 `GET /authenticator/key`，按上游使用 `encryptedKey` 和 `header`，以 404 表示尚无 Auth 密钥。使用 `GET /authenticator/entity/diff` 的 `sinceTime` 和 `limit` 分页，直到空页。保持现有解密与加密保险库存储链路。
- 保险库解锁后从绑定密文恢复令牌和主密钥，绑定校验拒绝空令牌，已有过期时间和 Ente 401 进入重新绑定流程。会话同步复选框只控制会话密文在本机或保险库保存。`enteCloudRead` 并未接入已绑定账户的保险库拉取路径，保留其验收门槛及导出功能现有的禁用状态。

## 修复

- onme 的官方 Ente Auth 绑定读取固定使用官方 API，带令牌和客户端标识头，显式使用 CORS、忽略 Cookie、拒绝重定向并禁用缓存。沿用直连链路。
- 数据源卡片显示请求进度、最近成功时间及本次写入保险库的新增、更新、删除及移入回收站数量。未应用的冲突和未导入条目的删除标记不计入。失败区分 Ente 401、其他 HTTP 状态码、网络或 CORS、解密、无效响应和保险库操作。
- 操作按钮按可用宽度换行并留出间距。破图来自数据源组件引用了此前已移除的 SVG。改为引用已随应用打包的官方 Ente Auth 图标。共享品牌资源未修改，检查时远端尚无 `feat/home-routing` 分支。

## 验证

- 合成只读拉取、同步和会话单测共 12 项通过。新增回归用例覆盖实际写入的四类计数、重复同步零写入计数和未导入条目的删除标记。
- 在生产页面的 Chromium 上下文中携带无效合成令牌直连 Ente，请求可读取 CORS 响应，实测 ping 200、密钥 401、diff 401。
- 真实 Ente 账号验收由 Roye 在生产环境解锁保险库后点同步。测试未使用真实凭据，也未写入生产数据。
- 最终部署标签为 `deploy-20261222-ente-connect-fix-v2`，代码合并提交为 `f27a8cbd28`。[构建](https://github.com/chuyiyue/AuthWorkers/actions/runs/50865778322)和[部署](https://github.com/chuyiyue/AuthWorkers/actions/runs/50865783849)均通过。生产 `/api/v1/health` 返回 HTTP 200、`status: ok`、`version: 0.1.0`。
- 使用生产页面静态资源和 Chromium 浏览器拦截接口，模拟已绑定的 Ente Auth 会话和保险库。真实前端代码解封合成会话及 Auth 密钥，读取分页和删除标记，提交 7 次加密写入到夹具。手动同步显示新增、更新、删除、移入回收站各 1 条。验证了 HTTP 403、503、无效响应、解密失败、网络失败及 401 重新绑定提示，失败期间写入次数未增加。
- [桌面](ente-connect-shots/desktop-complete.png)和[手机](ente-connect-shots/mobile-complete.png)各保留四张截图，覆盖进行中、完成、HTTP 403 和会话过期。1440×900 和 390×844 均验证图标正常加载，按钮互不重叠，页面无横向溢出。
