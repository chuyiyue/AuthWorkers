# REPORT-V02-B: export/backup page wiring (line B)

Branch `feat/v0.2-export-ui`, based on line A's final commit `5f2e341` (`Add scoped WebDAV backups and format-aware restore previews`).
Working directory `/data/workspace/auth-workers/repo-v02-ui`.

Line B is the page on top of line A's core. Everything the page generates or
downloads is produced in the browser from `web/apps/auth/src/services/auth-workers/export/types.ts`
(plus its `create-backup` / `preview-restore` implementations); the Worker is
never in the path of a plaintext file, and no request in this work carries OTP
secrets or Ente credentials.

## What was built

### Page structure (`ExportPage.tsx`, rewritten)

Top to bottom:

1. **Plaintext warning card** - always visible, before any action, body from the
   core key `authWorkers.export.plaintextWarning`.
2. **Sources card** - reads the KV vault through `vault-session`, shows entry
   count plus trash and unsynced counts, with a refresh action. A locked,
   unavailable or failing source is reported as such; it never renders as "0
   entries".
3. **Scope** - radios for all entries / by source partition / explicit selection,
   a summary line (`全部 5 条 · 回收站 1 条 · 未同步 1 条`), and the entry list for
   explicit selection. Default scope is every KV entry, including unsynced and
   trashed entries, per the brief's backup default.
4. **Format** - radios for `ente-text`, `json`, `otpauth`, `csv`,
   `ente-encrypted` and `authbackup`, each with an ⓘ hint rather than inline
   duplicate prose. Plaintext and portable formats carry a tag; the Ente official
   export row stays visible but disabled, with the acceptance condition under it.
5. **Password panel** (backup formats) - two fields, match acknowledgement and a
   strength hint.
6. **Acknowledgements** then **export action** - the action is disabled with the
   reason stated until the password pair matches or the plaintext confirmation is
   ticked.
7. **Restore panel** - file pick, backup password, preview, then apply.
8. **WebDAV panel** - target fields, upload of the last file or a freshly built
   identical one, fetch and preview.

### New files (`web/apps/auth/src/components/auth-workers/`)

| File | Role |
| --- | --- |
| `export-formats.ts` | Format table, label keys, gated/disabled reasons, partition rules, capability parsing, `loadExportCapabilities`, failure wording |
| `export-sources.ts` | Reading the KV source, entry rows, selection, scope summary, and a demo hook for the screenshot harness |
| `export-download.ts` | Blob + anchor download, object URL revoked after the click |
| `ExportControls.tsx` | `ActionStatus`, `ActionButton`, `FormatRadioGroup`, `CheckRow`, `PasswordField`, `BackupPasswordPanel`, `EntrySelectionList`, shared styles |
| `password-strength.ts` | Strength buckets and the 8-character floor |
| `useExportAction.ts` | Draft state, `entriesForDraft`, `runExport`, and the pure `exportBlock` gate |
| `RestorePanel.tsx` | Restore preview, trash count, skip/overwrite strategy, invalid rows, apply |
| `WebDavPanel.tsx` | WebDAV target, upload, fetch, preview, explicit failure classes |
| `export-writes.ts` | Import plan to KV vault write input |
| `export-strings.ts` | `enUS` / `zhCN` / `zhTW` for every new label |
| `export-demo.ts` | Synthetic 5-entry vault (1 trashed, 1 unsynced) and a `/api/v1/config` with `enteOfficialExport` off |
| `src/pages/export-demo.tsx` | Harness route, compiled out unless `NEXT_PUBLIC_EXPORT_DEMO=1` |

Modified: `ExportPage.tsx`, and the three i18n files (`enUS`, `zhCN`, `zhTW`)
which import `...exportX` and drop 12 stale v0.1 keys that the new copy replaces.
`aw_settings_export_body` was reworded from "not available yet" to "Export,
encrypted backup and restore" in all three languages.

### Behaviour the brief asked for, and where it is

- **Ente official export.** The row renders from the `enteOfficialExport`
  capability, which is still `false` in `web/apps/worker/src/capabilities.ts`.
  It is disabled, the reason text names the acceptance condition (waiting for
  verification against a real Ente account), and the radio cannot be checked.
  There is no fake button.
- **Backup defaults.** Scope defaults to all sources. Trashed and unsynced
  entries are included, and the restore preview shows the trashed count as its
  own metric, not folded into "new".
- **Copy rule.** No trailing full stops. Long explanations live in ⓘ bubbles
  only; the visible rows keep one short line.
- **Three languages.** zh-CN, zh-TW and en. `formatLabelKey` snake-cases format
  ids so i18next does not read the dashes as nesting separators.
- **Feedback.** Every action reports working, success (file name and entry count)
  or a readable failure. Wrong backup passwords say the file was identified but
  the password did not open it.
- **WebDAV.** A failing upload or fetch is classified as CORS, network or auth
  and says so in words, with a note that `box.oonn.me/dav` does not send CORS
  headers for `auth.oonn.me`. No failure path reports success.
- **Brand.** No change to brand name, logo or favicon.

## What is verified

### Unit tests - `web/apps/auth/tests/export-ui.test.ts`, 13 tests, all passing

```
npx vitest run tests/export-ui.test.ts   ->  Test Files 1 passed, Tests 13 passed
```

- defaults to every source, including trashed and unsynced entries
- selects by source partition and by explicit entry ids
- offers every implemented format and gates only the Ente official export
- enables the gated format only when the flag is on
- tells plaintext, password and portable formats apart
- builds the core's format argument from the confirmations
- keeps i18n key stems free of i18next nesting separators
- derives a WebDAV prefill name the core would also accept
- blocks on the gated format and explains why
- requires a password and its confirmation for a backup
- requires the acknowledgements a plaintext or portable format needs
- refuses an empty selection
- scores a password for the hint, length first

`tsc --noEmit` and `eslint` are clean for every new file. Seven
`react-refresh/only-export-components` warnings remain in `ExportControls.tsx`;
they are warnings, not errors, and come from exporting the shared style objects
alongside the components.

### Browser run - `export-shots/capture.mjs`, 22/22 checks passing

Playwright drives the demo harness at `http://localhost:3105/export-demo` with a
zh-CN locale, and asserts on the rendered text rather than on pixels:

```
PASS page renders its title
PASS plaintext warning is present before any action
PASS the warning body comes from the core key
PASS KV source is read
PASS summary counts trashed and unsynced entries
PASS Ente official export row is disabled with its reason
PASS the gated radio cannot be selected
PASS no page errors on first render
PASS password confirmation is acknowledged
PASS strength hint reacts to a long password
PASS download name carries the source, format and date
PASS the file is an encrypted envelope, not readable entries
PASS export reports success with the file name and its count
PASS restore preview detects the container format
PASS preview counts new rows
PASS preview counts the trashed row
PASS a wrong password is reported in words
PASS plaintext format asks for a confirmation
PASS mobile-01-export-page: the page renders on a phone
PASS mobile-01-export-page: nothing overflows horizontally
PASS mobile-02-dark: the page renders on a phone
PASS mobile-02-dark: nothing overflows horizontally
22/22 checks passed
```

The download check is worth calling out: the produced file was parsed and its
top-level keys are `format, version, kdf, cipher, ciphertext`. There is no
`entries` key, so the backup really is an envelope and not entries that happen
to have an extension.

### Screenshots - `export-shots/*.png`

Desktop 1440x900, zh-CN light unless noted:

- `export-shots/desktop-01-export-page.png` - top of the page: warning, source
  card with trash/unsynced counts, scope, the disabled Ente row
- `export-shots/desktop-02-backup-create.png` - password pair filled, match
  acknowledgement and strength hint visible
- `export-shots/desktop-03-backup-exported.png` - success line naming the file
  and its 5 entries
- `export-shots/desktop-04-restore-preview.png` - preview of the file just
  created: detected format `authbackup`, new and trashed counts
- `export-shots/desktop-05-restore-wrong-password.png` - readable wrong-password
  failure
- `export-shots/desktop-06-webdav-target.png` - WebDAV target fields and the
  upload failure
- `export-shots/desktop-07-plaintext-confirm.png` - JSON chosen, confirmation
  required before the button enables
- `export-shots/desktop-08-dark.png` - same page in dark

Mobile 390x844:

- `export-shots/mobile-01-export-page.png` - top of the page
- `export-shots/mobile-02-dark.png` - same in dark
- `export-shots/mobile-03-backup-create.png` - password panel
- `export-shots/mobile-04-restore-preview.png` - restore preview
- `export-shots/mobile-05-webdav-target.png` - WebDAV panel

To reproduce: `web/apps/auth` needs `NEXT_PUBLIC_EXPORT_DEMO=1`, then
`node export-shots/capture.mjs` with the dev server on port 3105. The script
imports Playwright from `/data/workspace/auth-workers/repo-v02-ui/web/node_modules`
and launches `/usr/bin/chromium`, so it does not depend on another worktree.

Two bugs the screenshot run caught, both fixed:

- The format group's visually hidden `<legend>` was laid out inside the
  fieldset's grid area, so it stayed 390px wide and pushed the page 25px past a
  390px viewport. The fieldset is now named with `aria-label` and there is no
  legend box at all. Both mobile overflow checks went from `overflow=25px` to
  `overflow=0px`.
- Three desktop shots were byte-identical because the capture helper scrolled
  back to the top before every screenshot. Shots are now anchored to the element
  they are about, so all thirteen differ.

## What is NOT verified

Stated plainly, because none of it was executed:

- **No deployed Worker routes.** The page was exercised against a local Next dev
  server with the `export-demo` harness supplying a synthetic vault and a mocked
  `/api/v1/config`. No deployed Worker served these requests.
- **No real Ente round trip.** No Ente login, no real OTP, no real account. The
  `ente-encrypted` format is disabled and its path never ran.
- **No real vault for restore or WebDAV writes.** The restore preview ran on a
  file this page itself produced. `writeImportPlan` (`export-writes.ts`) has
  never been executed against a real KV vault; the apply step is wired but
  unproven. The same holds for the WebDAV upload success path - only the failure
  path was reachable, because the CORS block is real.
- **The WebDAV CORS block is still there.** The page now surfaces it as an
  explicit CORS failure. That is the contract, not a fix; the block itself is
  unresolved and needs `box.oonn.me/dav` to allow `auth.oonn.me`.
- **Pre-existing test failures.** `web/apps/auth` has 8 failing tests in
  `tests/extension-cache.test.ts` before and after this work; they need
  `navigator.locks`, which the sandbox does not provide. Unrelated to line B.
- **Type resolution in this sparse tree.** `ente-accounts` / `ente-auth-wasm`
  types do not resolve because the sparse checkout lacks their built `pkg/`
  directories. The wasm packages were copied in locally only to make the dev
  server run, and are removed from the commit.

## Conflicts with the KV UI line

The KV UI line is working in `/data/workspace/auth-workers/repo-kv-ui`. That
directory was not modified; it was read once to copy the vault modules and the
wasm build into this worktree for local development, and both copies are removed
before committing.

The overlap is structural: both lines need
`web/apps/auth/src/services/auth-workers/vault/` (line B reads it, KV UI line
authors it) and both touch the i18n files. To keep the diff mergeable:

- Line B imports the vault contract and does not reimplement or edit it.
- Shared entry rows, source icons and the edit rule come from the existing
  `primitives.tsx` / `SourceFilter.tsx` rather than being forked.
- In the three i18n files the only changes are an import, one spread, and the
  removal of 12 v0.1 export keys that the new copy supersedes. No other key was
  touched, so a KV UI line addition elsewhere in those files merges without
  conflict.

If the KV UI line lands changes to `vault-session`'s exported shape, the only
line B file that needs following is `export-sources.ts`.

## Harness notes

`src/pages/export-demo.tsx` and `export-demo.ts` exist so the screenshots and the
browser checks do not need a logged-in Ente account. The route returns 404
unless `NEXT_PUBLIC_EXPORT_DEMO=1`, so a normal build has no demo surface. The
data is synthetic: five entries, one in the trash, one never synced, no real
secrets.

`formatLabelKey` snake-cases format ids on purpose. i18next treats `.` and other
separators as key nesting, so `ente-encrypted` had to become
`aw_export_format_ente_encrypted`; there is a test pinning that.
