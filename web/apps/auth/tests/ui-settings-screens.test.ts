import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { vaultEnUS, vaultZhCN, vaultZhTW } from "../src/i18n/vault";
import { mcpEnUS } from "../src/i18n/mcp";

/**
 * The screens after the vault password was removed.
 *
 * Roye 2026-12-22 09:11 removed the vault password and the PIN, and 09:13 asked
 * for one flat settings list with the menu cut down to the codes page and
 * signing out. Those are UI decisions, so they are checked against the source
 * that renders them: no unlock/password/PIN copy may come back, and the vault's
 * first screen must not ask for anything except when a vault predates the
 * change.
 *
 * Reading the components is deliberate — the app ships as a static export, and a
 * rendering test would need a browser for something that is a rule about the
 * text and the props a screen offers.
 */

const read = (path: string) =>
    readFileSync(join(import.meta.dirname, "..", "src", path), "utf8");

/**
 * Copy that only made sense while a vault password or a PIN existed.
 *
 * `aw_vault_pin_entry` is not on the list: it labels pinning a code to the top
 * of the list, which has nothing to do with the PIN that unlocked the vault.
 */
const removedCopy = [
    "aw_vault_locked_",
    "aw_vault_pin_box",
    "aw_vault_pin_set",
    "aw_vault_pin_unlock",
    "aw_vault_pin_label",
    "aw_vault_pin_section",
    "aw_vault_pin_hint",
    "aw_vault_lock_",
    "aw_vault_password_",
    "aw_vault_unlock_",
    "aw_vault_unlock_submit",
    "aw_vault_init_forget_warning",
    "aw_vault_init_same_password",
];

/** The settings page's destinations, in the order it lists them. */
const settingsHrefs = [
    "/data-sources",
    "/export",
    "/cloud-sync",
    "/vault?panel=trash",
    "/mcp-settings",
];

test("no screen or string offers a vault password, a PIN or a lock again", () => {
    for (const locale of [vaultEnUS]) {
        for (const key of removedCopy)
            expect(
                Object.keys(locale).filter((entry) => entry.startsWith(key)),
            ).toEqual([]);
    }
    // Creating a vault is not a screen or a string any more: the deployment has
    // one vault and the first visit initializes it. Only the one-time migration
    // of an older vault, and an unreadable key, still have copy.
    expect(
        Object.keys(vaultEnUS).filter((entry) =>
            entry.startsWith("aw_vault_init_"),
        ),
    ).toEqual([]);
    expect(vaultEnUS).toMatchObject({
        aw_vault_prepare_failed_title: expect.any(String),
        aw_vault_migrate_title: expect.any(String),
        aw_vault_unreadable_title: expect.any(String),
    });
    const screens = [
        "components/auth-workers/VaultPage.tsx",
        "components/auth-workers/VaultUnlock.tsx",
    ];
    for (const screen of screens) {
        const source = read(screen);
        for (const call of [
            "aw_vault_pin_box",
            "aw_vault_pin_unlock",
            "aw_vault_lock_",
            "aw_vault_password_",
            "aw_vault_locked_",
        ])
            expect(source).not.toContain(call);
    }
});

test("the vault screen has no lock control and asks for nothing on a plain open", () => {
    const page = read("components/auth-workers/VaultPage.tsx");
    // No unlock PIN, no "lock now", no idle/hidden policy branch. Pinning a
    // code to the top of the list is unrelated and stays.
    expect(page).not.toContain("onLock");
    expect(page).not.toMatch(/\bpinMode\b|unlockWithPin|setPin\b/);
    expect(page).not.toContain("visibilitychange");
    // The states the screen can be in, and only those. There is no
    // "uninitialized" screen: a missing vault is initialized on the way in.
    for (const state of ["loading", "migration", "unreadable", "failed"])
        expect(page).toContain(state);
    expect(page).not.toContain("VaultNotInitialized");
    expect(page).not.toContain('"uninitialized"');
    const unlock = read("components/auth-workers/VaultUnlock.tsx");
    // No creation screen at all: no component and no "create" button.
    expect(unlock).not.toContain("VaultNotInitialized");
    expect(unlock).not.toContain("createVaultNow");
    expect(unlock).not.toContain("aw_vault_init");
    // The migration is the only password field left, and it says "once".
    expect(unlock).toContain('type="password"');
    expect(vaultEnUS.aw_vault_migrate_title).toMatch(/once/i);
});

test("the access log names a reason, never the Worker's code for it", () => {
    // The Worker logs a category (`not_found`, `credential`, …). Each one has a
    // short wording of its own; a category this build does not know is dropped
    // instead of being drawn as the code, and `entries:<n>` is a count, not a
    // category, so a successful page read says nothing extra.
    const page = read("components/auth-workers/McpPage.tsx");
    // The row draws the mapped phrase, and the one template literal left is the
    // mapping itself, which only runs for a reason in the list above.
    const row = page.slice(page.indexOf("const AuditRow"), page.indexOf("const AUDIT_TOOLS"));
    expect(row).toContain("detailReason(event)");
    expect(row).not.toContain("event.reason");
    expect(page).toContain("AUDIT_REASONS.has(event.reason)");
    expect(page).toContain("event.entryId ||");
    for (const reason of [
        "disabled",
        "credential",
        "rate_limited",
        "unknown_tool",
        "invalid_params",
        "not_found",
        "unsupported_entry",
        "vault_unavailable",
        "audit_unavailable",
    ]) {
        expect(mcpEnUS).toMatchObject({
            [`aw_mcp_audit_reason_${reason}`]: expect.any(String),
        });
        expect(page).toContain(`"${reason}"`);
    }
});

test("settings is one flat list, and the menu keeps only settings and sign-out", () => {
    // The list is data now (`navigation.ts`), so the page cannot grow a second
    // entry point beside it and the test reads the same source the page does.
    const settings = read("components/auth-workers/navigation.ts");
    const found = [...settings.matchAll(/href: "([^"]+)"/g)].map(
        (match) => match[1],
    );
    expect(found).toEqual(settingsHrefs);
    const page = read("components/auth-workers/SettingsPage.tsx");
    // Every row is the shared one; no screen carries its own list item.
    expect(page).toContain("ListRow");
    expect(page).toContain("settingsDestinations");
    // A flat list has no nested sections to open.
    expect(page).not.toContain("Accordion");
    expect(page).not.toContain("Collapse");

    const primitives = read("components/auth-workers/AppMenu.tsx");
    const menu = primitives.slice(
        primitives.indexOf("export const AppMenu"),
        primitives.indexOf(
            "export const ",
            primitives.indexOf("export const AppMenu") + 1,
        ),
    );
    // One destination, one action, and nothing else: every list of screens in
    // the header is what made the menu a second settings page.
    for (const gone of [
        "onDataSources",
        "onExport",
        "onAbout",
        "onTrash",
        "onSync",
        "onVault",
        "extra",
        "/data-sources",
        "/export",
        "/about",
    ])
        expect(menu).not.toContain(gone);
    for (const kept of ["onSettings", "onLogout"]) expect(menu).toContain(kept);
    // The sections the vault page used to carry in the menu are rows in
    // settings, and the vault screen reads them back from the URL.
    const vault = read("components/auth-workers/VaultPage.tsx");
    expect(vault).not.toContain("VaultSectionMenu");
    expect(vault).toContain("router.query.panel");
    // Roye 2026-12-22 17:24 merged the sync history into the data sources
    // screen: the old panel is a forward, never a second copy of the page.
    expect(settings).not.toContain("/vault?panel=sync");
    expect(vault).toContain('"/data-sources#sync-history"');
    expect(read("components/auth-workers/DataSourcesPage.tsx")).toContain(
        "SyncHistorySection",
    );
});

/**
 * The settings list is one column of equal rows. These are the rules the row
 * layout depends on, checked at the shared layer so no screen can pass a style
 * that makes one row taller or tinted than the next.
 */
test("the settings rows share one height and one icon box", () => {
    const design = read("components/auth-workers/design.ts");
    const settings = read("components/auth-workers/SettingsPage.tsx");
    const ui = read("components/auth-workers/ui.tsx");

    // One number for the row, shared by every list row.
    expect(design).toMatch(/export const rowMinHeight = 52;/);
    expect(ui).toContain("minHeight: rowMinHeight");
    expect(settings).toContain("rowIconSize");
    expect(settings).toContain("rowIconRadius");
    // The icon square is a token now, not a literal per screen.
    expect(settings).not.toMatch(/width: 30,\s*\n\s*height: 30/);
});

test("no settings row carries a background of its own", () => {
    const settings = read("components/auth-workers/SettingsPage.tsx");
    const ui = read("components/auth-workers/ui.tsx");
    // The row links paint only on hover/active; the resting state is the card.
    expect(ui).toContain("backgroundColor: \"transparent\"");
    expect(settings).not.toMatch(/<ListRow[^>]*sx=\{\{[^}]*backgroundColor/);
});

test("settings rows have no subtitles or hints", () => {
    const settings = read("components/auth-workers/navigation.ts");
    expect(settings).not.toContain("InfoHint");
    for (const key of [
        "aw_settings_vault_body",
        "aw_settings_trash_body",
        "aw_settings_datasources_body",
        "aw_settings_export_body",
        "aw_settings_about_body",
    ])
        expect(settings).not.toContain(key);
    // The component stays available for the other screens that still use it.
    expect(read("components/auth-workers/ui.tsx")).toContain(
        "export const InfoHint",
    );
});

test("the code list has no footer block pointing to data sources or settings", () => {
    const grid = read("pages/auth.tsx");
    expect(grid).not.toContain("DataSourceFooter");
    expect(grid).not.toContain("aw_grid_vault_note");
    expect(grid).not.toContain("aw_grid_empty_vault");
    const strings = read("i18n/vault.ts");
    expect(strings).not.toContain("aw_grid_vault_note");
    expect(strings).not.toContain("aw_grid_empty_vault");
    expect(strings).not.toContain("aw_grid_empty_start");
});

test("legacy pages redirect and the vault screen initializes by itself", () => {
    expect(read("pages/welcome.tsx")).toContain("router.replace(homeRoute)");
    expect(read("pages/about.tsx")).toContain('from "./welcome"');
    // A missing vault is filled in on the way to the list, not by a button.
    const page = read("components/auth-workers/VaultPage.tsx");
    expect(page).toContain("ensureVaultReady");
    expect(page).not.toContain("VaultNotInitialized");
    const session = read("services/auth-workers/vault/ui-session.ts");
    expect(session).toContain("ensureVaultReady");
    expect(session).toContain("createVault()");
    expect(session).not.toContain("createVaultNow");
});

test("the data source screen has a confirmed recovery entry instead of the dead unlock button", () => {
    const page = read("components/auth-workers/DataSourcesPage.tsx");
    expect(page).not.toContain("aw_vault_unlock_submit");
    expect(page).not.toContain("aw_datasource_unlock_note");
    expect(page).toContain("VaultRecoveryCard");
    const rebuild = read("components/auth-workers/VaultRebuild.tsx");
    expect(rebuild).not.toContain("window.confirm");
    expect(rebuild).toContain("rebuildVault");
    expect(rebuild).toContain('role="dialog"');
    for (const language of [vaultEnUS, vaultZhCN, vaultZhTW])
        expect(language).toMatchObject({
            aw_vault_rebuild_title: expect.any(String),
            aw_vault_rebuild_action: expect.any(String),
            aw_vault_rebuild_confirm_title: expect.any(String),
            aw_vault_rebuild_confirm_body: expect.any(String),
            aw_vault_rebuild_confirm_action: expect.any(String),
            aw_vault_rebuild_failed: expect.any(String),
            aw_binding_vault_unavailable: expect.any(String),
            aw_binding_session_disabled: expect.any(String),
            aw_binding_failed: expect.any(String),
        });
});
