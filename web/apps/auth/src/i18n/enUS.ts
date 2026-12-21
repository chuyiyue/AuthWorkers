/** `en-US` strings added by this project. @see ./index.ts */
export const enUS = {
    aw_title: "OnMe",
    aw_welcome_to: "Welcome to {{brand}}",
    aw_app_description: "Self-hosted authenticator and data source manager",
    aw_username: "Username",
    aw_login_title: "Sign in",
    aw_login_subtitle: "Administrator account for this deployment",
    aw_login_submit: "Sign in",
    aw_login_signing_in: "Signing in",
    aw_login_invalid: "Wrong username or password",
    aw_login_throttled: "Too many attempts, wait a moment and try again",
    aw_login_network:
        "Cannot reach the server, check the connection and try again",
    aw_login_no_ente_hint:
        "After signing in you can bind Ente as an optional advanced data source",
    aw_login_independent_notice: "Independent project, not operated by Ente",
    aw_ente_optional_title: "Optional advanced source",
    aw_ente_optional_hint:
        "Ente Cloud is an optional advanced feature; codes are stored in this deployment's own KV vault, and adding them by hand never depends on Ente",
    aw_ente_back: "Back",
    aw_ente_passkey_title: "This account requires a passkey",
    aw_ente_passkey_body:
        "Passkey verification hands off to Ente Accounts and calls back to this domain, which is not on its allowed callback list, so it is not supported here",
    aw_ente_passkey_reason:
        "To continue, turn off passkeys for this account in the Ente app and try again",
    aw_welcome_title: "Welcome",
    aw_welcome_signed_in_as: "Signed in as {{username}}",
    aw_welcome_version: "Version {{version}}",
    aw_entry_ente_title: "Bind Ente data source (optional)",
    aw_entry_ente_body:
        "Reads codes from an existing Ente account, while codes are still added in this deployment's vault",
    aw_entry_ente_action: "Bind",
    aw_entry_kv_title: "Create KV vault",
    aw_entry_kv_body:
        "Self-contained codes stored in this deployment's own vault",
    aw_entry_restore_title: "Restore backup",
    aw_entry_restore_body: "Recover codes from an encrypted backup file",
    aw_settings_datasource_body: "Bound sources and sync status",
    aw_settings_export_body: "Export and backup, not available yet",
    aw_settings_about_body: "Version, copyright and source",
    aw_settings_logout_body: "End this session on this browser",
    aw_about_title: "About",
    aw_about_version: "Version {{version}}",
    aw_about_identity_title: "About this app",
    aw_about_identity_hint:
        "OnMe keeps its own brand so it is never mistaken for the official Ente app",
    aw_about_identity_body:
        "OnMe is an independent client that reads OTP codes from a bound Ente account and shows them here. It is not an Ente product and is not operated by Ente",
    aw_about_links_title: "Links",
    aw_about_source_code: "Source code",
    aw_about_upstream_project: "Upstream project",
    aw_about_upstream_product: "Ente Auth",
    aw_about_license: "License",
    aw_about_colophon_title: "Copyright",
    aw_about_derivative_notice:
        "Based on Ente Auth, modified for self-hosting under the AGPL-3.0",
    aw_about_no_telemetry:
        "No third-party analytics and no remote account lookups",
    aw_datasource_title: "Data sources",
    aw_datasource_subtitle: "Where the codes on the main screen come from",
    aw_datasource_ente_name: "Ente Cloud",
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
    aw_datasource_add_title: "Add another source",
    aw_datasource_add_body: "A second Ente account or a KV vault",
    aw_datasource_add_reason: "v0.1 supports exactly one read-only source",
    aw_export_title: "Export and backup",
    aw_export_subtitle:
        "Not available in v0.1, this screen shows the intended shape",
    aw_export_plaintext_warning_title: "Plaintext export is risky",
    aw_export_plaintext_warning_hint:
        "An encrypted export needs a passphrase you choose; a plaintext one needs nothing, which is the problem",
    aw_export_plaintext_warning_body:
        "A plaintext export writes every secret to a readable file. Anyone who gets that file can generate your codes. Prefer an encrypted export, and delete a plaintext file as soon as it has been imported",
    aw_export_scope_title: "Scope",
    aw_export_scope_body: "Which entries to include",
    aw_export_scope_hint:
        "A selected-entries export follows the filters on the main screen",
    aw_export_scope_all: "All entries",
    aw_export_scope_all_body: "Every code from every bound source",
    aw_export_scope_selected: "Selected entries",
    aw_export_scope_selected_body: "Only the entries you pick",
    aw_export_format_title: "Format",
    aw_export_format_body: "How the file is written",
    aw_export_format_hint:
        "Encrypted exports are the default; plaintext has to be chosen deliberately",
    aw_export_format_encrypted: "Encrypted backup",
    aw_export_format_encrypted_body: "Protected by a passphrase you set",
    aw_export_format_plaintext: "Plaintext",
    aw_export_format_plaintext_body: "Readable by anyone who opens the file",
    aw_export_run_title: "Export",
    aw_export_run_disabled: "Export",
    aw_grid_edit_in_ente: "Codes are read-only here, edit them in the Ente app",
    aw_grid_empty_not_bound:
        "No codes yet, bind an Ente data source to load them",
    aw_source_filter_label: "Filter by source",
    aw_source_filter_single_reason:
        "Only one data source is bound, so there is nothing to filter yet",
    aw_source_all: "All sources",
    aw_source_ente: "Ente Cloud",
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
};
