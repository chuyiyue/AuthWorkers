# Auth Workers API (`web/apps/worker`)

v0.1 scaffold for the Auth Workers API: a Hono app on Cloudflare Workers that
serves the `/api/v1` surface and delegates everything else to the static frontend
through the `ASSETS` binding.

This directory is **not** part of the upstream Ente web workspace. It carries its
own `package.json` and `package-lock.json` so that `web/package.json` and
`web/package-lock.json` stay untouched. Install and run it from this directory:

```bash
cd web/apps/worker
npm install --workspaces=false   # --workspaces=false keeps npm out of the parent workspace
npm run typecheck
npm test
npm run dev                      # wrangler dev, reads web/wrangler.jsonc
```

`--workspaces=false` matters: `web/package.json` declares `apps/*` as npm
workspaces, so a plain `npm install` here would rewrite the upstream
`web/package-lock.json` and hoist dependencies into `web/node_modules`.

## Surface

Both endpoints are implemented. Every `/api/*` response carries
`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/v1/health` | `{ success: true, data: { status: "ok", service: "auth-workers", version } }` |
| GET | `/api/v1/config` | `appName`, `allowRegistration`, `version`, and the `capabilities` flags |
| any | unknown `/api/*` | `404` `{ success: false, error: { code: "NOT_FOUND", message } }` |
| wrong | known `/api/v1/*` path | `405` `{ success: false, error: { code: "METHOD_NOT_ALLOWED", message } }` with `Allow` |
| GET | non-`/api/*` | passed to `env.ASSETS.fetch`; `503` `ASSETS_UNAVAILABLE` if the binding is missing or throws |

`HEAD` is accepted where `GET` is. The bare `/api` and `/api/` roots return the
same `404` envelope rather than reaching the asset binding.

### Capability flags

`src/capabilities.ts` holds the twelve flags from
`docs/upstream-audit.md` ("阻塞和默认关闭能力"). Each is
`{ enabled: false, enableWhen: "<acceptance condition>" }`. Flags are
compile-time constants: there is no environment variable, KV entry or request
field that can turn one on, so enabling a flag requires a reviewed code change
that also records its acceptance evidence.

### Static assets

`web/wrangler.jsonc` points `assets.directory` at `./apps/auth/out` with
`run_worker_first: ["/api/*"]`, so `/api/*` never reaches the asset binding and
all other paths are served by it. That directory does not exist yet: the
original frontend build is still blocked (see `docs/upstream-audit.md`), so
`wrangler deploy` and `wrangler dev` in this workspace need it to be present.
Until then `/api/*` works on its own.

### Logging

The worker performs no application logging. Request bodies, cookies and
`Authorization` headers are never read into logs; a test asserts this.

## Configuration

`web/wrangler.jsonc` sets `name` `auth-workers`, `compatibility_date`
`2026-12-21`, vars `APP_NAME` / `ALLOW_REGISTRATION` (`"false"`), and
`observability.enabled: false`.

- **No `routes`.** The config deliberately omits routing so that a deploy cannot
  detach `auth.oonn.me` from another worker. Bind the domain as a separate step.
- **No KV.** The `AUTH_KV` binding is commented out with the enable steps inline.
  A placeholder namespace id would make deploys fail, and no real namespace is
  created in this phase.

Secrets (`SESSION_SECRET`, `SETUP_TOKEN`) belong in `wrangler secret put`, never
in `vars`.

## Verification status

Run on a Cloudflare box, Node 22.23.3 / npm 10.9.9, wrangler 4.176.1.

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | pass, no diagnostics |
| `npm test` (`vitest --run`) | 21 tests, 21 passed |
| `wrangler deploy --dry-run` | bundles, 52.10 KiB (13.83 KiB gzip); binds `ASSETS`, `APP_NAME`, `ALLOW_REGISTRATION` |
| `wrangler dev` (local workerd) | serves all routes as in the table above |

The vitest suite covers health, config (all flags false, each with `enableWhen`,
none enableable from the environment), the 404/404-root/405 error envelopes,
`no-store` and `nosniff` headers, `ASSETS` delegation and its 503 fallbacks, and
the no-logging guarantee. `ASSETS` is mocked in tests; the runtime behavior was
checked separately with `wrangler dev`.

Not verified, by design: no deployment, no KV namespace, no domain binding, no
real data.

## Rules this scaffold follows

- No Ente API is invented. These are project-owned endpoints only, as defined in
  DEVELOPMENT.md section 11.
- No plaintext OTP logic exists server-side; there is no OTP code here at all.
- Files under `rust/`, `web/packages/`, `web/apps/*` and the upstream lockfiles
  are untouched.
