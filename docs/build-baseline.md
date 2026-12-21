# Auth Workers v0.1 构建基线

> 历史说明：Auth Workers 已更名为 OnMe。

上游基线为 `d4ebed04f433f44f32a8825531ff7078f348a455`。GitHub Actions 使用完整工作树和浅克隆，在 Ubuntu runner 上生成 Web Auth 静态导出。

## 复现构建

在磁盘空间充足的 Linux 环境中，从本分支的检出目录执行以下命令。box1 只做轻量检查。若工作树启用了 sparse checkout，先执行 `git sparse-checkout disable`，或重新克隆到有足够空间的环境。

```bash
node --version  # v24.x
rustup toolchain install stable --profile minimal --target wasm32-unknown-unknown
rustup default stable
rustc --version
cargo --version
cd web
npx --yes npm@11.12.1 ci
npx --yes npm@11.12.1 run build:auth
```

- Node 24 来自上游 `.github/workflows/deploy-web-apps.yml`。npm 11.12.1 来自 `web/package.json`。完整 workspace 安装使用 `web/package-lock.json`，遵循 `web/.npmrc` 中的 `ignore-scripts=true`。锁文件记录 Next.js 16.5.2、React 19.3.1 和 TypeScript 6.0.3。
- `build:auth` 依次运行 prelogin WASM、Auth WASM 和 `npm exec --workspace auth -- next build --webpack`。两个 WASM workspace 均使用 npm 依赖 `wasm-pack@0.15.1`，以 `--target bundler --no-pack` 构建到各自的 `web/packages/wasm/*/pkg`。npm 包在需要时下载 wasm-pack 二进制。
- 上游 Web 部署 workflow 未固定 Rust 版本。此 workflow 显式安装 stable 和 `wasm32-unknown-unknown`，并记录构建当次的 Rust/Cargo 版本。
- Web 构建闭包包含 `web/apps/auth`、共享包（含 Accounts 和 Base）、两个 WASM workspace，以及锁文件声明的完整 npm workspace。Rust 闭包包含 `rust/Cargo.toml`、`rust/Cargo.lock`、`rust/bindings/wasm/{prelogin,auth,lib}`、`rust/crates/{accounts,core}`。保留完整检出以满足 Cargo workspace 成员及路径依赖解析。

## 上游部署与环境

`web-deploy.yml` 在定时或手动执行时把含 `auth` 的应用列表传给 `deploy-web-apps.yml`。后者将列表作为 `APPS`，执行 `npm ci`、`npm audit --audit-level critical` 和各应用的构建脚本，打包静态站点。独立发布 job 使用 `CLOUDFLARE_ACCOUNT_ID` 和 `CLOUDFLARE_API_TOKEN` 将站点部署到 Ente Pages 项目的 `deploy/auth` 分支。上游 build job 未为 Auth 注入环境变量。Auth 默认继承 Base 中的 `output: "export"` 和异步 WebAssembly 配置。普通 Web 导出使用默认环境，扩展模式的 `NEXT_PUBLIC_ENTE_IS_EXTENSION` 保持未设置。

## CI 与集成

[分支的 GitHub Actions 运行列表](https://github.com/chuyiyue/AuthWorkers/actions?query=branch%3Afeat%2Fv0.1-build-baseline)

CI 已跑通：[run 50830774297](https://github.com/chuyiyue/AuthWorkers/actions/runs/50830774297)（2026-12-21 23:11 SGT 触发，build job 1 分 49 秒成功）。产物 `web/apps/auth/out` 共 6.9 MiB、140 个文件，含 index.html 与两个 WASM（`_next/static/wasm/1d69c7b22f320077.wasm`、`_next/static/wasm/7074e8ae20497697.wasm`），artifact `auth-workers-static-export` 约 2.5 MiB，保留 7 天。注：gh OAuth 凭据缺 `workflow` scope，含 workflow 的分支须用 SSH 账号密钥推送。

构建验证要求 `web/apps/auth/out` 中有非空 `index.html`、`_next/static` 下的 JavaScript 和 `_next` 下的 WASM。CI 摘要记录产物大小、文件数和 WASM 路径。集成线可在 CI 成功后下载保留 7 天的 `auth-workers-static-export`，将其内容用作 `web/apps/auth/out` 的静态文件。Workers 路由与浏览器 WASM 加载另行验收。

Phase 0 的已知阻塞是 sparse 工作树缺少 prelogin 的 `Cargo.toml`。完整检出用于覆盖该缺口。
