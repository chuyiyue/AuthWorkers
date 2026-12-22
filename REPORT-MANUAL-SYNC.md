# REPORT-MANUAL-SYNC

Branch `feat/manual-sync`, base `origin/feat/auth-workers-v0.1` @ `230e4a0737`.
Two commits on the branch, both pushed to `git@github.com:chuyiyue/AuthWorkers.git`:

- `37043d075a` — code and tests;
- the commit that adds this report — the branch head, `git log -1` on
  `feat/manual-sync`.
Author and committer: `chuyiyue <92413270+chuyiyue@users.noreply.github.com>`.

Scope: 验证码同步改手动同步，不要每次打开都刷新. Not merged, not tagged, not
deployed. No real account, no production data, no real Ente request in any run.

## Trigger-point inventory and disposition

| # | Trigger (base `230e4a0737`) | Disposition |
|---|---|---|
| 1 | `vault-session.ts` `mount()` restored every connected Ente source with `restoreEnteSession(id, "open")`, which decrypted and then pulled | **Kept as a read, pull removed.** `mount()` still restores each source so the row knows its state and the engine exists, but passes `{ sync: false }`, which returns before `engine.syncNow()` |
| 2 | Default trigger `"open"` in `vault-session.ts` `restoreEnteSession` and `ente-sessions.ts` `store.restore` | **Changed.** Both defaults are now `"manual"`. A page open never relies on the default anyway — it passes `sync: false` explicitly |
| 3 | `bind-account.ts:137` `restoreEnteSession(id, "bind")` | **Kept.** Binding is an explicit action and its first pull is what shows the user their codes. Still recorded as `bind`, still fire-and-forget |
| 4 | `DataSourcesPage.tsx` `syncNow()` — mirrored KV only, relied on the open-time pull for data | **Changed.** Now calls `syncEnteSource(id, "manual")`: pull Ente, then mirror by mode. Display-only sources are pulled and not mirrored, and do not throw. Spinner / busy / notice kept |
| 5 | `DataSourcesPage.tsx` `changeMode` → mirror | **Changed.** Kept immediate, but now pulls first via `syncEnteSource(id, "manual")` so it mirrors fresh data |
| 6 | `SourceSessionToggle` / `setEnteSessionSyncEnabled` | **Unchanged, still no pull.** Flipping the switch only writes the flag; the user syncs with the button |
| 7 | `visibilitychange`, other timers, page mounts | **Verified unchanged.** No `visibilitychange` anywhere in the app; the only `setInterval` uses are the local TOTP roll. Mounts still open the vault and read KV, which is unchanged |
| 8 | Sync history `open` records | **No new `open` rows are produced.** `history.ts` parsing and the three-language `aw_sync_trigger_open` label are kept so old rows still render. `vault-demo` synthetic record changed `open` → `manual` |

Also changed while implementing #4/#5: `mirrorSourceIntoVault` now reads the
rows the last pull left for the source (`liveEntries`) as well as the persisted
ones. A just-finished pull keeps its rows there, so without this the mirror
would copy the previous run's data and report a success it had not earned.

## Behaviour

- Opening the vault, refreshing, the home page, the data source page and the
  settings page: no Ente request, no sync-history write. Codes already in KV
  render as before.
- The row's bubble starts as `pending` — "Not synced yet · last HH:MM" using
  the last run the vault remembers, or "Not synced yet" if there is none. It
  never shows `syncing` or `failed` on open. Chip tone is `neutral`, not red.
- Only three actions pull: the sync button (`manual`), binding a new account
  (`bind`), and switching a source to mirror (`manual`).
- A manual pull that fails, expires or is revoked throws `EnteSyncError`
  carrying the restoration; the row goes `failed`, the notice says
  `aw_datasource_sync_failed`, and nothing is mirrored. The failure lands in
  sync history once, as `manual`.
- No new local state: nothing is written to localStorage or IndexedDB. Copy is
  in `i18n/vault.ts` for zhCN, zhTW and enUS, with no trailing full stops;
  i18n parity passes.

## Files changed

Source:
- `web/apps/auth/src/services/auth-workers/vault/vault-session.ts`
- `web/apps/auth/src/services/auth-workers/vault/ente-sessions.ts`
- `web/apps/auth/src/services/auth-workers/vault/ui-session.ts`
- `web/apps/auth/src/components/auth-workers/DataSourcesPage.tsx`
- `web/apps/auth/src/components/auth-workers/sync-badges.ts`
- `web/apps/auth/src/components/auth-workers/vault-demo.ts`
- `web/apps/auth/src/i18n/vault.ts`

Tests:
- `web/apps/auth/tests/manual-sync.test.ts` (new, 7 tests)
- `web/apps/auth/tests/ente-sessions.test.ts`
- `web/apps/auth/tests/sync-history.test.ts`
- `web/apps/auth/tests/data-source-ui.test.ts`

## Test and build results

- `npm run test --workspace auth`: **180 passed, 1 failed (181)**.
  The one failure is `tests/extension-cache.test.ts > shows saved codes before
  the diff resolves, then coalesces opens and honors the cooldown`. It is a
  **pre-existing baseline failure**: it fails identically on the untouched base
  commit before any change in this branch, and it exercises the extension
  popup cache, which this change does not touch.
- `tsc --noEmit -p apps/auth/tsconfig.json`: **exit 0, no errors.**
- `npm run build:auth`: **succeeded**, all 35 routes exported, including
  `/data-sources` and `/vault`.
- Worker not changed, so its tests were not run.

New tests prove, at the vault-session level with a counting stand-in for the
Ente engine:
- opening the vault (`unlock()`, twice, plus a re-open) reads the session and
  makes **zero** pulls, and writes no history, including for an expired
  session;
- the sync button pulls exactly once with trigger `manual` and mirrors;
- a display-only source pulls and does not mirror, without throwing;
- a pull that cannot run rejects with `EnteSyncError` and mirrors nothing;
- binding pulls once and records `bind`;
- switching the session off and on pulls nothing.

## Screenshots and the network-count assertion

Directory: `/data/workspace/manual-sync-shots/` (outside the repo, as briefed).

- `manual-sync-desktop-1-before.png` — 1280×900, data source page after opening
- `manual-sync-desktop-2-after.png` — 1280×900, after pressing sync
- `manual-sync-mobile-1-before.png` — 390×844, after opening
- `manual-sync-mobile-2-after.png` — 390×844, after pressing sync
- `manual-sync-desktop-3-vault-open.png` — 1280×900, the vault page on open
- `verify.json` — the raw measurements the claims below come from

Script: `/data/workspace/manual-sync-shots.cjs`. It drives the app's own
synthetic harness (`vault-demo.ts`, behind `NEXT_PUBLIC_VAULT_DEMO=1`), which
serves the Worker's routes and stands in for Ente's `/authenticator/key` and
`/authenticator/entity/diff` from inside the page. Every account and secret on
screen is a placeholder.

Assertion results:

| View | Ente pulls while loading | Ente pulls after sync click | Before shows waiting | After shows synced |
|---|---|---|---|---|
| Desktop 1280×900 | **0** | **1** | yes | yes |
| Mobile 390×844 | **0** | **1** | yes | yes |
| Vault page, open | **0** | n/a | n/a | n/a |

Both network-level and harness-level counters agree on 0 before the click.
Because the harness answers Ente in-page, a real network request never fires;
the browser-level counter is still recorded in `verify.json` alongside the
harness counter, so a genuine request would show up there too.

## Notes and open points

- The `rust/` tree is tracked at HEAD but absent from this sparse worktree, so
  `build:*:wasm` could not run as-is. I added `rust` to the sparse-checkout of
  **this worktree only** (14 MB) and built the two wasm packages, which the
  auth build needs. The build outputs are gitignored; I removed `rust/target`
  (266 MB) and `.next` afterwards to protect the tight disk. Disk at finish:
  about 880 MB free.
- The three 404s visible in the browser console on harness pages are the
  static export missing `images/*` assets; they are unrelated to sync and
  predate this change.
- Old `open` history rows are deliberately still supported for reading. If the
  coordinator wants them relabelled in the UI, that is a separate copy change.

DONE
