/** `en-US` strings added by this project. @see ./index.ts */
import { exportEnUS } from "@/components/auth-workers/export-strings";
import { vaultEnUS } from "./vault";
export const enUS = {
    aw_title: "onme",
    // Navigation and first-run guide
    aw_app_description: "Self-hosted authenticator and data source manager",
    aw_username: "Username",
    aw_login_title: "Sign in",
    aw_login_submit: "Sign in",
    aw_login_invalid: "Wrong username or password",
    aw_login_throttled: "Too many attempts, wait a moment and try again",
    aw_login_network:
        "Cannot reach the server, check the connection and try again",
    aw_ente_optional_title: "Ente Auth",
    aw_ente_optional_hint:
        "The vault and Ente Auth work independently. The vault keeps a complete backup of synced codes by account",
    aw_ente_back: "Back",
    aw_ente_passkey_title: "This account requires a passkey",
    aw_ente_passkey_for: "Passkey for {{email}}",
    aw_ente_passkey_body:
        "Ente Accounts verifies passkeys on its own domain and only calls back to Ente addresses, so this site reads the result by polling instead of receiving a callback",
    aw_ente_passkey_reason:
        "Ente will not call this site back, so the passkey step cannot complete here",
    aw_ente_passkey_handoff_title: "Verify the passkey with Ente",
    aw_ente_passkey_status_waiting: "Waiting for the Ente site",
    aw_ente_passkey_status_checking: "Checking the result",
    aw_ente_passkey_status_pending: "Not verified yet",
    aw_ente_passkey_check: "Check",
    aw_ente_passkey_reopen: "Reopen",
    aw_ente_passkey_alternatives: "If the passkey does not work",
    aw_ente_passkey_recovery: "Recover",
    aw_ente_passkey_copy_link: "Copy link",
    aw_ente_passkey_copied: "Copied",
    aw_ente_passkey_copy_failed:
        "Could not copy here, use the Ente link instead",
    aw_ente_passkey_opened: "Ente page opened in a new tab",
    aw_ente_passkey_change_email: "Switch account",
    aw_ente_passkey_other_account: "Use another account",
    aw_ente_passkey_expired: "Restart",
    aw_ente_passkey_no_accounts_url:
        "This browser did not keep the Ente session. Start the sign-in again from the Ente site",
    aw_ente_passkey_option_recover_title: "Verify with the recovery key",
    aw_ente_passkey_option_recover_body:
        "On the Ente site, Recover account accepts the recovery key for this passkey second factor",
    aw_ente_passkey_option_recover_action: "Open the Ente recovery step",
    aw_ente_passkey_option_web_title: "Sign in on the Ente Auth web app",
    aw_ente_passkey_option_web_body:
        "The official Ente Auth web app completes the passkey step on its own domain; sign in there, then open this list with the same account",
    aw_ente_passkey_option_web_action: "Open the Ente Auth web app",
    aw_entry_restore_title: "Restore backup",
    aw_entry_restore_body: "Recover codes from an encrypted backup file",
    aw_about_version: "Version {{version}}",
    aw_datasource_title: "Data sources",
    aw_datasource_ente_name: "Ente Auth",
    aw_datasource_ente_kind: "Read-only binding",
    aw_datasource_ente_hint:
        "Codes are read from your Ente account and cannot be changed here",
    aw_datasource_readonly_reason:
        "Read-only source: editing and deleting are done in the Ente app, not here",
    aw_datasource_sync_title: "Sync status",
    aw_datasource_sync_hint:
        "Counts come from the last successful sync with the bound source",
    aw_datasource_synced: "Synced entries",
    aw_datasource_failed: "Failed entries",
    aw_datasource_deleted: "Removed entries",
    aw_datasource_last_sync: "Last sync",
    aw_datasource_actions_title: "Source actions",
    aw_datasource_actions_body:
        "Available once export and re-binding are implemented",
    aw_datasource_export_title: "Export from this source",
    aw_datasource_export_body: "Write the bound codes to a file",
    aw_datasource_unbind_title: "Unbind",
    aw_datasource_unbind_body: "Remove this binding and its local snapshot",
    aw_datasource_unbind_reason:
        "Unbinding needs the vault and sync paths from v0.2, so it is disabled in v0.1",
    aw_datasource_add_title: "Bind",
    aw_datasource_add_body: "A second Ente account or a vault",
    aw_datasource_add_reason: "v0.1 supports exactly one read-only source",
    aw_export_title: "Export and backup",
    aw_export_plaintext_warning_body:
        "A plaintext export writes every secret to a readable file. Anyone who gets that file can generate your codes. Prefer an encrypted export, and delete a plaintext file as soon as it has been imported",
    aw_export_scope_body: "Which entries to include",
    aw_export_format_body: "How the file is written",
    aw_export_format_encrypted: "Encrypted backup",
    aw_export_format_encrypted_body: "Protected by a passphrase you set",
    aw_export_format_plaintext: "Plaintext",
    aw_export_format_plaintext_body: "Readable by anyone who opens the file",
    aw_export_run_disabled: "Export",
    aw_grid_edit_in_ente: "Codes are read-only here, edit them in the Ente app",
    aw_grid_empty_not_bound:
        "No codes yet, bind an Ente data source to load them",
    aw_source_filter_label: "Filter by source",
    aw_source_all: "All sources",
    aw_source_ente: "Ente Auth",
    aw_state_ready: "Ready",
    aw_state_syncing: "Syncing",
    aw_state_session_expired: "Session expired",
    aw_state_error: "Error",
    aw_state_disconnected: "Not bound",
    aw_readonly_badge: "Read-only",
    aw_more_menu: "More",
    aw_sample_data: "Sample data, not from a real account",
    aw_common_coming_soon: "Coming soon",
    aw_common_never: "Never",
    aw_source_code: "Source code",
    aw_disabled_phase_v02: "Planned for v0.2",
    aw_disabled_phase_v03: "Planned for v0.3",

    // Upstream keys that are empty or missing in this locale's Crowdin file.
    auth_copy_code_failed: "Couldn’t copy code",
    auth_load_codes_failed: "Couldn’t load your codes",
    auth_extension_sign_in_expired: "This sign-in window has expired",
    auth_extension_restart_sign_in:
        "Open the extension from your browser toolbar to continue",
    auth_extension_open_codes:
        "Open the extension from your browser’s Extensions menu to see your codes",
    auth_extension_signed_in: "You’re signed in",
    ...vaultEnUS,
    ...exportEnUS,
};
