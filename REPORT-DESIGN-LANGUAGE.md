# onme 设计语言统一

## 上游盘点 · d4ebed04

| 范围 | 上游源码与实测规则 | onme 偏离与处理 |
| --- | --- | --- |
| 字体 | `web/packages/base/components/utils/theme.ts` 使用 Inter Variable、默认 500、中等 600、粗体 700；h1–h6 48/32/24/22/20/18 px，body/small/mini/tiny 16/14/12/10 px | 保留已接入的 authTheme；移除 19/14.5/14/13/12/11 px 平行字号，引用 variant |
| 颜色 | Auth accent #9610d6；primary 浅 #000、深 #fff；theme ground 浅 #fff、深 #000，paper 浅 #fff、深 #1b1b1b；divider 为黑 12% / 白 16%；AuthLayout 自身使用 #f4f4f4/#161616 ground 和 #fff/#212121 island | ground 正好与 AuthLayout 一致，直接引用；去掉 #1f1f1f、自定义控制色和交互色，采用主题及 AuthLayout |
| 顶栏 | `web/apps/auth/src/components/AuthLayout.tsx` 使用水平 16/24、垂直 12/16 px、间距 12 px、30 px 标志；菜单为 36×36、10 px 圆角、18 px 图标、无边框。普通主题 IconButton 四周 12 px，圆形 | 旧顶栏偏紧且有边框，复用 Auth 工具按钮样式 |
| 列表 / 设置 | Auth 基线没有独立 Web 设置页或版本页；AccountMenu 仅下载移动版与退出。共享 `RowButton.tsx` 的设置组为 8 px 圆角、fill.faint、无重阴影，行 14 px 上下、16/12 px 左右、10 px 间距、20 px 无底图标、单行 48 px，尾图标由调用方提供 | 56→52 px 后仍保留 30 px 灰底方块与 16 px 图标；设置使用 RowButtonGroup/RowButton/RowButtonDivider 和 20 px 箭头 |
| 卡片 / 间距 | Auth 桌面内容 island 20 px 圆角、外距 24 px；共享主题 8 px 基准圆角，Paper elevation 0 无阴影，elevated 使用主题 shadow；Auth 顶栏无固定最大宽，搜索桌面 488 px | 设置类页面采用统一响应式 16/24 px 边距与共享主题 surface，保留 onme 760 px 阅读宽及首页布局宽度 |
| 按钮 / 输入框 | Button 12×16 px 内距、44 px 自然高度、4 px 圆角、16 px/600、保留字形、图标 20 px；TextField 默认 filled/dense、8 px 输入圆角 | 复用 MUI 按钮及输入主题；紧凑行操作沿用 small 角色 |
| 开关 / 对话框 | `EnteSwitch.tsx` 40×24、20 px thumb、绿色 #2eca45；Dialog 标题/内容/动作 16 px、主题遮罩、Paper 基准 8 px | MCP 接入 EnteSwitch；现有 MUI 对话框沿用主题 |
| 菜单 / 徽标 | Auth 菜单向下靠右、间隔 8 px、纸面最小 200 px / 圆角 12 px / stroke.faint；条目 14/600、18 px 图标、10×12 px 内距。基线 Auth 没有通用状态 chip；主题有分级文本、填充与语义色 | 复用 Auth 菜单样式与共享字号；下拉选中对号继续位于右侧，状态气泡保留语义色与反馈 |
| 版本 | Auth 基线无版本行；主题 mini 12/15 可用于元数据 | 设置尾注显示 0.1.0，保留源码与 Ente 链接 |

## 实现

- 设置用 Ente 的原生行按钮组承载五个目的地。保留回收站从设置返回的路由参数、源码链接和 Ente 署名。
- 数据源、导出与备份、云同步、回收站和 MCP 使用同一个页面框架、标题、按钮、卡片、分隔线与列表图标。数据源自选图标和验证码发行方标识继续按各自语义展示。
- MCP 开关使用共享 EnteSwitch。MCP 授权、备份恢复、同步和数据源模式沿用原有事件与服务调用。
- 各页共用右上菜单，依次为回收站、设置、退出登录。选择菜单延续向下展开与右侧对号。
- 首页沿用 960/1120 px 两种验证码布局宽度、网格和卡片操作。搜索样式、卡片表面与 20 px 圆角、工具按钮和弹出菜单向 Auth 基线对齐。

## 验证

- Auth 与 Worker 两包 TypeScript 检查通过。Worker Vitest 114 项通过。Auth Vitest 205 项通过，唯一失败为已知的 `extension-cache.test.ts` 缓存时序断言。
- 本地 `npm run build:auth` 完成 37 个静态页面产物，入口及两份 WASM 文件通过非空检查。

## 截图

截图在 `design-language-shots/`。文件名为 `<页面>-<宽度>-<主题>.png`，页面名为 `settings`、`data-sources`、`export`、`cloud-sync`、`trash`、`mcp`，宽度为 `1280` / `390`，主题为 `light` / `dark`。`menu-390-*.png` 补充菜单状态。截图使用本地 demo 的合成数据，验证码遮挡规则适用于捕获内容。

Chromium 以 390×844 和 1280×900 视口检查六页、两主题，共 24 组。每组均通过横向溢出检查。设置的五行各 48 px，左右图标 20×20 px。设置行在桌面宽 712 px，手机宽 358 px。六页顶栏高度分别为桌面 68 px、手机 60 px，返回与菜单按钮均为 36×36 px，圆角 10 px，图标 18×18 px。两主题的菜单均为「回收站 / 设置 / 退出登录」。

## 部署

部署标签 `deploy-20261223-5`。

- 部署提交 `4600feb2ac`。集成支构建与标签部署均成功。[集成构建](https://github.com/chuyiyue/AuthWorkers/actions/runs/51117546174) · [标签部署](https://github.com/chuyiyue/AuthWorkers/actions/runs/51117555686)
- 部署后匿名请求 `/`、`/api/v1/health`、`/settings`、`/data-sources`、`/export`、`/cloud-sync`、`/vault?panel=trash`、`/mcp-settings` 全部返回 HTTP 200。健康检查返回 `ok`，版本为 `0.1.0`。
- 已校验 26 个 PNG 文件的像素宽度。重拍时隐藏了浏览器滚动条。截图及部署结果的补充提交只更新报告和 PNG。

## 云同步追加

- WebDAV 地址、用户名、密码及最近一次上传和取回的时间与结果都走保险库 UiSettings。客户端以保险库主密钥加密后写入 KV，另一台设备解锁后读取同一份配置。设置写入沿用版本检查与重试，目标变更后不会沿用上一目标的操作结果。
- 云同步页显示配置状态、HTTPS 来源域名及上传和取回结果。WebDAV 配置、上传备份密码、取回文件名及解密密码分别收进 Ente 主题对话框。密码默认遮挡，关闭弹窗后恢复遮挡。备份解密密码与上传备份密码只在相应操作中使用。
- 复用 MUI 的 Dialog、Chip、Divider 和现有 Auth 按钮、密码强度与确认组件。来源诊断图标为 20 px，顶栏工具按钮为 36×36 px。简体、繁体和英文文案均已补齐。
- 两包 TypeScript 检查和生产构建通过。Worker Vitest 114 项通过。Auth Vitest 206 项通过，唯一失败为已知的 `extension-cache.test.ts` 时序断言。新增设置测试覆盖写入只含密文、解锁后回读、版本冲突重试及无变更写入跳过。
- Chromium 用合成账号和拦截的 WebDAV 端点实际执行配置保存、密码切换、加密上传及取回预览。重新打开配置弹窗时定位到已保存的地址，密码保持遮挡。状态页与编辑弹窗在 1280×900、390×844 和两种主题下均无横向溢出。云同步顶栏桌面 68 px、手机 60 px；截图为 `design-language-shots/cloud-sync-*.png`，其中 `cloud-sync-edit-*.png` 为编辑弹窗。
- 再跑六页 × 两个宽度 × 两个主题，共 24 组，全部无横向溢出。设置五行均为 48 px，左右图标均为 20×20 px。校验全部 30 张 PNG 的像素宽度。

### 追加部署

- 最终标签 `deploy-20261223-7`，部署提交 `695d087a39`。`deploy-20261223-6` 验证通过后，`-7` 部署了移入上传弹窗的原有备份密码校验和状态页的视觉细节。[最终集成构建](https://github.com/chuyiyue/AuthWorkers/actions/runs/51119909108) · [最终标签部署](https://github.com/chuyiyue/AuthWorkers/actions/runs/51119937180)
- 部署后匿名请求 `/`、`/api/v1/health`、`/settings`、`/data-sources`、`/export`、`/cloud-sync`、`/vault?panel=trash`、`/mcp-settings` 均返回 HTTP 200。健康检查返回 `ok`，版本为 `0.1.0`。已认证的配置、上传与取回使用本地合成数据验证。
