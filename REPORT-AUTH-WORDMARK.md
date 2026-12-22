# auth wordmark and settings — implementation report

Branch `feat/auth-wordmark-settings`, worktree `/data/workspace/auth-wordmark-wt`,
base `9bf6438715`. 44 files changed, +2938 / −3852.

The round had two halves that turned out to be the same job: one shared visual
language for every screen (`design.ts` + `ui.tsx`), and the wordmark/quick-nav
changes on top of it. Deleting the per-page styles is what made the wordmark and
the settings rework small enough to read.

---

## 1. Shared-component inventory

Two new modules hold the whole house style. No screen above them draws a card,
a row, a chip, a button or an empty state of its own.

### `components/auth-workers/design.ts` — the numbers

Tokens only, no components. Every screen reads these instead of repeating a hex
or a radius. Change a value here and every page follows.

| Group | Names | Why it exists |
| --- | --- | --- |
| Ground | `groundLight`, `groundDark` | one page background (`#f4f4f4` / `#161616`) |
| Surfaces | `surfaceLight/Dark`, `controlLight/Dark` | raised vs. recessed panels |
| States | `hoverLight/Dark`, `pressLight/Dark` | hover and press tints |
| Metrics | `rowMinHeight` (56), `pageMaxWidth` (760), `borderWidth` | rows line up across pages; the text column never changes width between screens |
| Radii | `radiusPage`, `radiusCard`, `radiusControl`, `radiusPill` | three radii, not the seven that existed before |
| Type | `fontSize` = `pageTitle`, `sectionTitle`, `rowTitle`, `body`, `caption`, `micro` | one scale, replacing a dozen ad-hoc px values |
| Helpers | `cardSx`, `pageGroundSx`, `appBarSx`, `toolButtonSx`, `popupPaperSx`, `cardPadding` | the theme-dependent parts, so a screen never needs `applyStyles("dark", …)` |

### `components/auth-workers/ui.tsx` — the components

| Component | Purpose | Consumers |
| --- | --- | --- |
| `PageShell` | ground + app bar + title/subtitle block + content column. The app bar holds the O mark, the `auth` wordmark and the overflow menu, or a back button and the page title. | Vault, Data sources, Settings, Export, About, Onboarding |
| `Card` | the one surface every panel uses (`plain` for row lists, `padded` otherwise) | all of the above, plus Restore, WebDAV, Vault rebuild/unlock, About |
| `SectionHeader` | title + optional ⓘ hint + optional trailing control, inside a card | Data sources, Export, Restore, Vault rebuild/unlock |
| `ListRow` | one row: title, description, leading mark, trailing slot, action line, `onClick` (button + chevron) or `href` (anchor + custom `trailing` mark), expandable `children` | Settings, Data sources, About, Onboarding, Vault trash, Sync history |
| `Chip` | status bubble: dot or icon, label, five tones (`neutral/success/warning/critical/accent`), optional pulse | Data sources (per-source state), Sync history (run outcome) |
| `AppButton` | the one button: three tones, two sizes (`page`/`row`), fixed label, spinner in the icon slot while busy, visible press state | Data sources, Vault, Vault entry form, Vault rebuild/unlock, Onboarding, Data source edit |
| `buttonSx` | the same style, exported for the cases that must draw a non-button that still looks like one | Export page, Restore panel, Export controls |
| `EmptyState` | one icon, one sentence, at most one action; `busy` for loading | Vault (loading, no results), Data sources, Vault empty, Extension unlock |
| `Footnote` | the one-line footnote under a page | Data sources, About, Vault empty, Export |
| `Notice` | problem banner with `role="alert"` | Admin login, Vault, Credentials, Vault rebuild |
| `InfoHint` | focusable ⓘ + tooltip, for copy that does not deserve permanent space | most screens |
| `DisabledNote` | always-visible reason under a disabled control | Export, Restore |
| `ChoiceMenu` | one select-style control (render-prop trigger, opens downward, tick right) | Data sources (storing mode) |
| `ToolButton` | square toolbar control (back arrow, etc.) | `PageShell` |
| `Spinner`, `InlineSpinner`, `MotionKeyframes` | progress indicators and the keyframes they need | buttons and loading states |
| `DownChevron` | the chevron on a choice trigger | `ChoiceMenu` |

`components/auth-workers/AppMenu.tsx` is the overflow menu, extracted from
`AuthLayout` so the app bar owns it. Two items: Settings, Sign out.

### Deleted duplicate implementations

| Deleted | Replaced by |
| --- | --- |
| `primitives.tsx` (498 lines: local card, row, chip, button, empty state) | `ui.tsx` |
| `SettingsShell.tsx` (151 lines) | `PageShell` |
| `AppNav.tsx` (159 lines: the top quick-nav row) | nothing — the app bar's `AppMenu` replaces it |
| `VaultSyncControls.tsx` (326 lines) | `ListRow` + `Chip` + `AppButton` on the data-sources page |
| `SourceModeControl.tsx` (136 lines: the second mode control) | `ChoiceMenu` (one control, one tick) |
| `SyncStatusBubble.tsx` (194 lines) | `Chip` |
| `SyncStatus.tsx` (58 lines) | `Chip` + `syncChipLabel()` in `sync-badges.ts` |
| `secondaryButtonSx` / `primaryButtonSx` in `ExportControls.tsx` | `buttonSx()` |
| `smallButtonSx` in `ExportControls.tsx` | `buttonSx("secondary", "row")` |
| `secondaryButtonSx` / `primaryButtonSx` in `VaultEntryForm.tsx` | `buttonSx()` (+ a 3-line `cancelButtonSx` for the `ml: auto` placement) |
| `secondaryButtonSx` / `saveButtonSx` in `DataSourceEdit.tsx` | `AppButton` |
| All of `VaultEmptyState`'s hand-drawn panel | `EmptyState` + `Footnote` + `AppButton` |

---

## 2. Wordmark

`BrandWordmark.tsx` gained a variant instead of a second component:

- `WordmarkVariant.ShopLogo` — the existing drawn `onme` wordmark. Still the
  product name on the Login screen, About, and every string that names the
  product.
- `WordmarkVariant.AppBar` — a new drawn SVG path set reading **`auth`**, with
  `aria-label="auth"`. This is the only place the word `auth` appears.

The app bar draws the O mark (`BrandLogo`, 26 px) then the `auth` wordmark, as
one unit, so no screen can render half of it.

**Ente stays Ente.** `AuthShell` with `brand="ente"` (used by `EnteBindingShell`
for every step of the binding flow) passes no logo override, so `AuthPageShell`
falls back to upstream's `EnteLogo` — the original four-path wordmark in an
844×264 viewBox. Verified on the running page: `enteWordmark: true` at desktop
and mobile, `authWordmark: 0` on that flow. The `ente` text, the "Ente Auth"
panel heading and the Ente favicon are untouched.

## 3. Quick-nav row removed

`AppNav.tsx` rendered a row of links under the app bar on every signed-in screen.
It is gone from every page; the same destinations live in the overflow menu
(Settings) and in the settings list. Captured proof: on all 16 page/width
combinations, `document.querySelectorAll("nav").length == 0` and the shell above
`<main>` holds exactly two children — the header and the main column.

## 4. Settings pages

`navigation.ts` no longer holds "nav destinations" and an "active route"; it holds
`settingsDestinations` — data (href, label key, body key, icon, secondary flag) —
which `SettingsPage` renders as `ListRow`s in one card, and which the back target
of every page reads through `backTargetFor`.

Entries: `Vault`, `Trash` (`/vault?panel=trash`), `Data sources`, `Export`,
`About`, plus the secondary `/welcome?guide=1` row. The separate "Sync history"
row is gone because that content now lives on the data-sources page.

## 5. Data sources: bubbles, filled cards, merged sync history

`/data-sources` is now one page:

- title + subtitle from `PageShell`;
- `SectionHeader` ("Accounts") over a **filled** `Card` of `ListRow`s: the vault
  row, then one row per bound Ente source;
- each row ends in a `Chip` status bubble (`success` when synced, `warning` while
  a run is in progress with a pulsing dot, `critical` on failure, `neutral` for
  the local-only vault);
- the storing-mode choice is one `ChoiceMenu` per Ente row, tick on the current
  value;
- fixed-label `AppButton`s with the spinner in the icon slot, so a row does not
  change width while saving;
- `SyncHistorySection` (`id="sync-history"`) below, rendered from the same row
  and chip components, then one `Footnote`.

`/vault?panel=sync` now redirects to `/data-sources#sync-history` instead of
drawing a second sync screen, so there is one history implementation.

## 6. Per-page change table

| Page | Before | After |
| --- | --- | --- |
| Vault (`/vault`) | own header, own nav row, own toolbar/empty/loading styles | `PageShell` + `EmptyState` + `ListRow` trash; `?panel=trash` is the only panel that keeps a back button |
| Trash | inline dialog styles | `ListRow` with restore/purge `AppButton`s, delete dialog on `AppButton` |
| Data sources | two cards, two mode controls, off-page sync screen | merged page as above |
| Settings | bespoke shell + nested groups | one card of `ListRow`s from `settingsDestinations` |
| Export | `SettingsShell`, `AuthWorkersCard`, three local button styles | `PageShell`, `Card`, `buttonSx` |
| Restore / WebDAV | local card + buttons | `Card`, `SectionHeader`, `buttonSx`, `AppButton` |
| About | nested anchor inside a fake row | `ListRow href=` (real anchor, browser affordances kept) + out-arrow `trailing` |
| Onboarding (`/welcome`) | own card/button/step styles | `PageShell` + `Card` + `ListRow` + `AppButton` |
| Vault rebuild / unlock | own panels and buttons | `Card`, `SectionHeader`, `Notice`, `AppButton` |
| Admin login | `AuthShell` (unchanged brand = `onme`) | only the i18n ordering fix below; Ente logo never appears here |
| Ente binding (`/login-ente`) | upstream Ente logo/text | unchanged on purpose |

## 7. Defect found and fixed on the way

`_app.tsx` rendered a screen as soon as the **shared** locale finished loading,
but merged this app's own `aw_*` strings in a `useEffect` — which runs after
that first commit. Any page that painted in that commit showed raw keys
(`aw_login_title`, `aw_username`, …). It was reproducible on `/login-demo` and
is visible on the base build too.

Fix: the readiness flag is now `sharedStringsReady && stringsMerged`; the merge
runs while the shared locale is still loading and the screen renders only once
both are true. After the fix the capture reports `unresolvedKeys: []` on the
login screen and on all 18 captures.

## 8. Verification

| Check | Command | Result |
| --- | --- | --- |
| Types | `cd web/apps/auth && ../../node_modules/.bin/tsc -noEmit -p tsconfig.json` | clean |
| Tests | `../../node_modules/.bin/vitest --run` | 162 passed, 1 failed |
| Build | `NEXT_PUBLIC_VAULT_DEMO=1 NEXT_PUBLIC_EXPORT_DEMO=1 ../../node_modules/.bin/next build --webpack` | exit 0, static export in `web/apps/auth/out/` |
| Capture | `node /data/workspace/auth-wordmark-shots.cjs` | 19 PNGs + `verify.json` |

The one failing test is `tests/extension-cache.test.ts > shows saved codes before
the diff resolves…`, and it fails identically on the base commit `9bf6438715`
(confirmed earlier by stashing this branch's work). It is unrelated to this
change.

## 9. Screenshots

`/data/workspace/auth-wordmark-shots/`, all from the app's own synthetic harness
(`vault-demo.ts`: invented issues/accounts, placeholder secrets, no real account,
no real OTP, no network beyond 127.0.0.1).

| Page | Desktop 1280×900 | Mobile 390×844 |
| --- | --- | --- |
| Home (codes) | `vault-desktop-1280.png` | `vault-mobile-390.png` |
| Trash | `vault-trash-desktop-1280.png` | `vault-trash-mobile-390.png` |
| Settings | `settings-desktop-1280.png` | `settings-mobile-390.png` |
| Data sources + sync history | `data-sources-desktop-1280.png` | `data-sources-mobile-390.png` |
| Export | `export-desktop-1280.png` | `export-mobile-390.png` |
| About | `about-desktop-1280.png` | `about-mobile-390.png` |
| Welcome / guide | `welcome-desktop-1280.png` | `welcome-mobile-390.png` |
| Admin login (`onme` brand) | `login-desktop-1280.png` | `login-mobile-390.png` |
| Ente binding (original Ente logo + `ente`) | `login-ente-desktop-1280.png` | `login-ente-mobile-390.png` |
| Overflow menu | `appmenu-desktop-1280.png` | — |

`verify.json` holds, per capture: the app bar's marks and labels, whether any
`nav` exists, the content width, card radii, row heights, the first 900
characters of visible text, console errors and failed requests. On every capture:
no `nav`, content width 760 (desktop) / 390 (mobile), no `aw_*` keys on screen,
no console errors.

`src/pages/login-ente-demo.tsx` is new: `/login-ente` sits behind
`RequireAdminSession` and behind a Worker call, so a static export of the real
page shows a loader. The harness page renders the same two pieces the real page
renders (`EnteBindingShell` + upstream `LoginContents`) over the harness session.
It is gated on `NEXT_PUBLIC_VAULT_DEMO=1` like every other harness page.

## 10. Risks and what is not done

- **Remaining local styles.** `VaultCodeCard.tsx`, `SourceFilter.tsx`,
  `SourceSessionToggle.tsx`, `SourceIconPicker.tsx` and `ExportControls`' field
  styles still carry some sx of their own. They are shapes with no second
  implementation (there is only one code card, one filter), so they were left
  alone rather than folded into `ui.tsx` and made generic for a single caller.
  The duplicated *implementations* — three card styles, five secondary buttons,
  two chip components, two sync screens, two mode controls — are gone.
- **Dark mode** was not captured, only light. The tokens carry dark values and
  every component applies them, but the screenshots were taken in the default
  scheme.
- **`ListRow` on a phone** wraps the trailing slot under the title
  (`flexBasis: 100%`), which is deliberate but was only checked on data sources
  and settings; a row with both a chip and two buttons on a 320 px screen was not
  measured.
- **The quick-nav removal** leaves the settings page as the only index of
  destinations besides the overflow menu. That is the brief, but it is one fewer
  click path to `/welcome` than before.
