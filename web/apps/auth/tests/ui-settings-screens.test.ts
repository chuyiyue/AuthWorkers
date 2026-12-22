import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { vaultEnUS } from "../src/i18n/vault";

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
    "/vault",
    "/vault?panel=trash",
    "/vault?panel=sync",
    "/data-sources",
    "/export",
    "/about",
];

test("no screen or string offers a vault password, a PIN or a lock again", () => {
    for (const locale of [vaultEnUS]) {
        for (const key of removedCopy)
            expect(
                Object.keys(locale).filter((entry) => entry.startsWith(key)),
            ).toEqual([]);
    }
    // The vault's two remaining prompts are its own: creating one, and the
    // one-time migration of a vault that predates the change.
    expect(vaultEnUS).toMatchObject({
        aw_vault_init_title: expect.any(String),
        aw_vault_migrate_title: expect.any(String),
        aw_vault_unreadable_title: expect.any(String),
    });
    const screens = ["components/auth-workers/VaultPage.tsx", "components/auth-workers/VaultUnlock.tsx"];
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
    // The four states the screen can be in, and only those.
    for (const state of ["loading", "uninitialized", "migration", "unreadable"])
        expect(page).toContain(state);
    const unlock = read("components/auth-workers/VaultUnlock.tsx");
    // One button for a first run: no password field on the create screen.
    const create = unlock.slice(unlock.indexOf("VaultNotInitialized"));
    expect(create.slice(0, create.indexOf("VaultMigration"))).not.toContain(
        "type=\"password\"",
    );
    // The migration is the only password field left, and it says "once".
    expect(unlock).toContain("type=\"password\"");
    expect(vaultEnUS.aw_vault_migrate_title).toMatch(/once/i);
});

test("settings is one flat list, and the menu keeps only settings and sign-out", () => {
    const settings = read("components/auth-workers/SettingsPage.tsx");
    // Every destination is a row of the same list, in the same order.
    const found = [...settings.matchAll(/href: "([^"]+)"/g)].map(
        (match) => match[1],
    );
    expect(found).toEqual(settingsHrefs);
    // A flat list has no nested sections to open.
    expect(settings).not.toContain("Accordion");
    expect(settings).not.toContain("Collapse");

    const primitives = read("components/auth-workers/primitives.tsx");
    const menu = primitives.slice(
        primitives.indexOf("export const AppMenu"),
        primitives.indexOf("export const ", primitives.indexOf("export const AppMenu") + 1),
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
    const page = read("components/auth-workers/VaultPage.tsx");
    expect(page).not.toContain("VaultSectionMenu");
    expect(page).toContain("router.query.panel");
});

test("the guide offers to open a vault that exists, and the create screen is the only place that creates one", () => {
    const guide = read("components/auth-workers/OnboardingPage.tsx");
    // The guide is the screen an old link lands on. It may not mention creating a
    // vault: a vault that exists is opened from here, and one that does not is
    // created on the code list, where the status is actually known.
    expect(guide).not.toContain("aw_vault_init");
    expect(guide).toContain("aw_onboarding_open_vault");
    expect(guide).toContain('router.push("/vault")');
    // Creating one is offered exactly once, from the code list's own status.
    const page = read("components/auth-workers/VaultPage.tsx");
    expect(page).toContain("prepareVault");
    expect(page).toContain('"missing"');
    expect(page).toContain("VaultNotInitialized");
});
