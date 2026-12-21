# Ente Cloud 登录品牌修正

基于 `709032e`，Ente 账号页面使用 `d4ebed04` 的 Ente 字标、页面图标和鸭子插画。OnMe 自有页面沿用原有品牌。站点标题、安装图标与 PWA 清单仍标识 OnMe 部署。

## 逐页盘点

| 页面或状态 | 归属 | 品牌处理 |
| --- | --- | --- |
| `/login-ente` | Ente Cloud 绑定入口 | Ente 字标、图标与原版鸭子 |
| `/verify` | Ente 邮箱验证码 | Ente 字标、图标与原版鸭子 |
| `/credentials` | Ente 密码、账号密钥验证及 Passkey 提示 | Ente 字标、图标与原版鸭子，长说明在 ⓘ 中 |
| `/two-factor/verify` | Ente 二次验证 | Ente 字标、图标与原版鸭子 |
| `/two-factor/recover` | Ente 二次验证恢复 | Ente 字标、图标与原版鸭子 |
| `/passkeys/recover` | Ente Passkey 恢复 | 共享独立页面使用 Ente 字标、图标与原版鸭子 |
| `/passkeys/finish` | Ente Passkey 回调 | Ente 页面图标，回调等待画面只有加载指示 |
| `/recover` | Ente 账号恢复 | Ente 字标、图标与原版鸭子 |
| `/generate` | Ente 密钥生成和恢复密钥展示 | Ente 字标、图标与原版鸭子 |
| `/change-password?op=reset` | Ente 恢复流程中的密码重设 | Ente 字标、图标与原版鸭子 |
| `/change-password` | 修改已登录的 Ente 账号密码 | 居中账号布局使用 Ente 字标与图标，操作对象为 Ente 账号 |
| `/two-factor/setup` | 为 Ente 账号配置二次验证 | 导航栏使用 Ente 字标与图标，操作对象为 Ente 账号 |
| `/signup` | 上游保留的 Ente 账号注册页 | 共享独立页面使用 Ente 字标、图标与原版鸭子 |
| `/login` | OnMe 管理员登录 | 沿用 OnMe |
| `/auth` | OnMe 主面板与扩展的登录入口、解锁、完成和错误状态 | 沿用 OnMe，实际 Ente 登录进入 `/login-ente` |
| `/welcome` | OnMe 欢迎页 | 沿用 OnMe |
| `/about` | OnMe 关于页 | 沿用 OnMe |
| `/settings` | OnMe 设置页 | 沿用 OnMe |
| `/export` | OnMe 导出页 | 沿用 OnMe |
| `/data-sources` | OnMe 数据源管理 | 沿用 OnMe |
| `/share` | OnMe 分享页 | 沿用 OnMe |
| `/` | OnMe 首页路由 | 沿用 OnMe |
| `/logout` | 登出过渡页 | 沿用 OnMe 页面图标 |
| `/404` | 返回首页的过渡页 | 沿用 OnMe 页面图标 |

## 改动文件

- `web/apps/auth/src/components/AuthShell.tsx` 和 `web/packages/accounts/components/auth/AuthPageShell.tsx` 按调用方选择字标与鸭子素材，沿用共享布局与动画
- `web/apps/auth/src/components/auth-workers/EnteBindingShell.tsx` 选择 Ente，`EnteBindingParts.tsx` 将 Passkey 长说明移入 ⓘ，`credentials.tsx` 在需要 Passkey 时显示该提示
- `web/apps/auth/src/auth-page-config.ts` 为独立共享账号页提供 Ente 外壳，让设置页面使用原有 Ente 字标，并移除旧的 `EnteStepSlot.tsx`
- `web/apps/auth/src/pages/_app.tsx` 和 `web/packages/base/components/Head.tsx` 为 Ente 账号路由选用原版页面图标
- `web/apps/auth/public/images/ente-auth-ducky.svg` 和 `ente-favicon.png` 从上游基线原样提取

## 验证

- `git diff --check` 通过，两个新增素材和上游基线逐字节相同，现有 Ente 字标组件及路径数据与上游基线一致
- 静态核查全部页面入口与共享布局调用，本机未安装依赖、未执行构建、未登录真实 Ente 账号
- GitHub Actions 的 Auth Workers build 通过 workflow_dispatch 在此分支运行，构建和静态导出结果由该次运行记录
