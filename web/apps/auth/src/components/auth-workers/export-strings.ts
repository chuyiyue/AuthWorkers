/**
 * Copy for the export and backup screens.
 *
 * Kept in one module, like the vault's, for the same reason: the same strings
 * appear in the export picker, the backup panel, the restore preview and the
 * WebDAV target form, and three locale files drifting apart is how a
 * translation ends up half-applied. Punctuation rule from the brief: no
 * trailing full stop; anything longer than a sentence lives in an ⓘ tooltip,
 * not inline under a control.
 *
 * Three groups of keys are fixed elsewhere and are not defined here:
 * - `authWorkers.export.plaintextWarning`, the key the export core exports
 *   (`plaintextWarningKey`) so a caller cannot warn with something else.
 * - the core's error sentences, which are shown verbatim because they name the
 *   actual problem ("Incorrect backup password or damaged backup").
 */
export const exportEnUS = {
    // Page frame
    aw_export_refresh: "Refresh",
    aw_export_loading: "Reading the vault and bound sources",

    // Plaintext warning (core key, then the short lines around it)
    "authWorkers.export.plaintextWarning":
        "Anything exported as text, JSON, URI or CSV can be opened by whoever gets the file, and every one of those files can still generate your codes. Prefer an encrypted backup, and delete a plaintext file as soon as it has been imported",
    aw_export_plaintext_warning_title: "Plaintext export is risky",
    aw_export_partition_confirm:
        "I understand the source and sync details are dropped for portable formats",

    // Sources
    aw_export_sources_title: "Sources",
    aw_export_source_kv: "Vault",
    aw_export_source_kv_body: "This deployment's own codes",
    aw_export_source_ente: "Ente Auth",
    aw_export_source_ente_body: "Read-only, optional",
    aw_export_source_count: "{{count}} codes",
    aw_export_source_trashed: "{{count}} in trash",
    aw_export_source_locked:
        "The vault is not ready, recover it on the data sources page",
    aw_export_source_error: "Could not be read, try again",
    aw_export_source_unavailable:
        "Read access to Ente is still waiting for verification, so it is not offered yet",
    aw_export_source_unbound:
        "No Ente account is bound, so there is nothing to read here",
    aw_export_sources_failed:
        "Some sources could not be read and are not part of this export",

    // Scope
    aw_export_scope_title: "Scope",
    aw_export_scope_all: "Everything",
    aw_export_scope_sources: "Chosen sources",
    aw_export_scope_selected: "Chosen codes",
    aw_export_selection_summary:
        "{{total}} codes · {{trashed}} in trash · {{notSynced}} not synced · {{sources}} sources",
    aw_export_selection_empty:
        "Nothing is selected, so there is no file to write yet",
    aw_export_select_all: "Select all",
    aw_export_select_none: "Select none",
    aw_export_select_visible: "Select code",
    aw_export_entries_title: "Codes",
    aw_export_entry_trashed: "In trash",
    aw_export_entry_not_synced: "Not synced",
    aw_export_entry_hotp: "HOTP",
    aw_export_entries_more: "{{count}} more not shown, they are still included",
    aw_export_entries_search: "Search codes",
    aw_export_entries_no_match: "No code matches the search",
    aw_export_selected_count: "Selected {{count}}",

    // Formats
    aw_export_format_title: "Format",
    aw_export_format_ente_text: "Ente text",
    aw_export_format_json: "JSON",
    aw_export_format_otpauth: "otpauth links",
    aw_export_format_csv: "CSV",
    aw_export_format_ente_encrypted: "Ente official encrypted JSON",
    aw_export_format_authbackup: ".authbackup",
    aw_export_format_awaiting:
        "Waiting for acceptance against a real Ente account, so it stays off",
    aw_export_format_experimental: "Experimental",
    aw_export_format_plaintext_tag: "Plaintext",
    aw_export_format_encrypted_tag: "Encrypted",
    aw_backup_title: "Encrypted backup",
    aw_backup_action: "Back up",
    aw_export_plaintext_ack: "I understand",
    aw_export_run_title: "Export",
    aw_export_run_action: "Export",
    aw_export_run_success:
        "Downloaded {{filename}}, {{count}} codes, keep it somewhere safe",
    aw_export_run_failed: "The file could not be built",
    aw_export_password_needed: "Set a backup password first",
    aw_export_confirm_needed: "Tick the confirmation above first",

    // Backup password
    aw_backup_password_title: "Backup password",
    aw_backup_password_label: "Password",
    aw_backup_password_show: "Show",
    aw_backup_password_hide: "Hide",
    aw_backup_password_repeat_label: "Repeat password",
    aw_backup_password_too_short:
        "At least {{count}} characters, a sentence works better than a word",
    aw_backup_password_mismatch: "The two passwords differ",
    aw_backup_password_match: "The two passwords match",
    aw_backup_password_strength: "Password strength",
    aw_backup_strength_weak: "Weak",
    aw_backup_strength_fair: "Fair",
    aw_backup_strength_good: "Good",
    aw_backup_strength_strong: "Strong",
    aw_restore_title: "Restore",
    aw_restore_file_label: "Backup or export file",
    aw_restore_file_choose: "Choose file",
    aw_restore_file_16mib: "Up to 16 MiB",
    aw_restore_password_label: "Backup password",
    aw_restore_password_needed: "This file needs its backup password",
    aw_restore_preview: "Preview",
    aw_restore_failed: "The file could not be read",
    aw_restore_format: "Detected format",
    aw_restore_destination: "Import into",
    aw_restore_destination_readonly: "Ente sources are read-only, so a restore lands in this vault",
    aw_restore_summary_additions: "New",
    aw_restore_summary_conflicts: "Conflicts",
    aw_restore_summary_duplicates: "Duplicates",
    aw_restore_summary_invalid: "Unreadable rows",
    aw_restore_summary_trashed: "In trash",
    aw_restore_conflicts_title: "Conflicts",
    aw_restore_strategy_label: "Conflict strategy",
    aw_restore_strategy_skip: "Skip",
    aw_restore_strategy_overwrite: "Overwrite",
    aw_restore_apply: "Restore",
    aw_restore_success:
        "Imported {{created}} new and updated {{updated}} codes",
    aw_restore_nothing: "Nothing to import with this strategy",
    aw_restore_apply_failed: "The import did not finish",
    aw_restore_clear: "Discard preview",
    aw_restore_invalid_title: "Rows that cannot be imported",
    aw_restore_invalid_row: "Row {{index}}: {{reason}}",
    aw_restore_locked:
        "The vault needs to be ready before importing, recover it on the data sources page",

    // WebDAV
    aw_webdav_title: "WebDAV target",
    aw_webdav_url_label: "Collection URL",
    aw_webdav_url_placeholder: "https://box.oonn.me/dav",
    aw_webdav_username_label: "Username",
    aw_webdav_password_label: "Password",
    aw_webdav_filename_label: "Backup file name",
    aw_webdav_upload: "Upload",
    aw_webdav_upload_success: "Uploaded {{filename}}",
    aw_webdav_upload_failed: "The upload did not complete",
    aw_webdav_download: "Fetch",
    aw_webdav_download_success: "Fetched {{filename}}",
    aw_webdav_download_failed: "The backup could not be fetched",
    aw_webdav_needs_target: "Fill the URL, username and password first",
    aw_webdav_cors_failure: "Probably CORS, the network or the credentials",
    aw_export_ok: "Done",

    // Cloud sync: the secondary screen under settings
    aw_cloud_sync_title: "Cloud sync",
    aw_cloud_sync_manual_title: "Manual backup",
    aw_cloud_sync_diagnostics_title: "Sources",
    aw_cloud_sync_diagnostic_reason: "Could not be read · {{reason}}",
    aw_backup_body:
        "Choose a scope, then a format; the file is written in this tab",
};

export const exportZhCN: typeof exportEnUS = {
    // Page frame
    aw_export_refresh: "刷新",
    aw_export_loading: "正在读取保险库与已绑定的数据源",

    // Plaintext warning
    "authWorkers.export.plaintextWarning":
        "以文本、JSON、URI 或 CSV 导出的文件，任何拿到它的人都能打开，而且这些文件本身还能生成你的验证码。请优先使用加密备份，并在导入后立即删除明文文件",
    aw_export_plaintext_warning_title: "明文导出有风险",
    aw_export_partition_confirm: "我明白可移植格式会丢失来源与同步信息",

    // Sources
    aw_export_sources_title: "数据源",
    aw_export_source_kv: "保险库",
    aw_export_source_kv_body: "本部署自有的验证码",
    aw_export_source_ente: "Ente Auth",
    aw_export_source_ente_body: "只读，可选",
    aw_export_source_count: "{{count}} 条",
    aw_export_source_trashed: "回收站 {{count}} 条",
    aw_export_source_locked: "保险库尚未就绪，请先在数据源页恢复",
    aw_export_source_error: "无法读取，请重试",
    aw_export_source_unavailable: "Ente 读取权限仍待验收，因此暂不提供",
    aw_export_source_unbound: "尚未绑定 Ente 账号，这里没有可读内容",
    aw_export_sources_failed: "部分数据源读取失败，未计入本次导出",

    // Scope
    aw_export_scope_title: "范围",
    aw_export_scope_all: "全部",
    aw_export_scope_sources: "所选数据源",
    aw_export_scope_selected: "所选条目",
    aw_export_selection_summary:
        "{{total}} 条 · 回收站 {{trashed}} 条 · 未同步 {{notSynced}} 条 · {{sources}} 个数据源",
    aw_export_selection_empty: "当前没有选中任何条目，还不会生成文件",
    aw_export_select_all: "全选",
    aw_export_select_none: "全不选",
    aw_export_select_visible: "选择条目",
    aw_export_entries_title: "条目",
    aw_export_entry_trashed: "回收站",
    aw_export_entry_not_synced: "未同步",
    aw_export_entry_hotp: "HOTP",
    aw_export_entries_more: "另有 {{count}} 条未显示，仍在导出范围内",
    aw_export_entries_search: "搜索条目",
    aw_export_entries_no_match: "没有匹配的条目",
    aw_export_selected_count: "已选 {{count}}",

    // Formats
    aw_export_format_title: "格式",
    aw_export_format_ente_text: "Ente 文本",
    aw_export_format_json: "JSON",
    aw_export_format_otpauth: "otpauth 链接",
    aw_export_format_csv: "CSV",
    aw_export_format_ente_encrypted: "Ente 官方加密 JSON",
    aw_export_format_authbackup: ".authbackup",
    aw_export_format_awaiting: "等待使用真实 Ente 账号验收，因此保持关闭",
    aw_export_format_experimental: "实验性",
    aw_export_format_plaintext_tag: "明文",
    aw_export_format_encrypted_tag: "加密",
    aw_backup_title: "加密备份",
    aw_backup_action: "备份",
    aw_export_plaintext_ack: "我已了解",
    aw_export_run_title: "导出",
    aw_export_run_action: "导出",
    aw_export_run_success: "已下载 {{filename}}，共 {{count}} 条，请妥善保管",
    aw_export_run_failed: "无法生成该文件",
    aw_export_password_needed: "请先设置备份密码",
    aw_export_confirm_needed: "请先勾选上方确认项",

    // Backup password
    aw_backup_password_title: "备份密码",
    aw_backup_password_label: "密码",
    aw_backup_password_show: "显示",
    aw_backup_password_hide: "隐藏",
    aw_backup_password_repeat_label: "再次输入密码",
    aw_backup_password_too_short: "至少 {{count}} 个字符，一句话比一个词更好",
    aw_backup_password_mismatch: "两次输入的密码不一致",
    aw_backup_password_match: "两次输入的密码一致",
    aw_backup_password_strength: "密码强度",
    aw_backup_strength_weak: "弱",
    aw_backup_strength_fair: "一般",
    aw_backup_strength_good: "好",
    aw_backup_strength_strong: "强",
    aw_restore_title: "恢复",
    aw_restore_file_label: "备份或导出文件",
    aw_restore_file_choose: "选文件",
    aw_restore_file_16mib: "最大 16 MiB",
    aw_restore_password_label: "备份密码",
    aw_restore_password_needed: "该文件需要它的备份密码",
    aw_restore_preview: "预览",
    aw_restore_failed: "无法读取该文件",
    aw_restore_format: "识别到的格式",
    aw_restore_destination: "导入到",
    aw_restore_destination_readonly: "Ente 来源为只读，恢复写入本保险库",
    aw_restore_summary_additions: "新增",
    aw_restore_summary_conflicts: "冲突",
    aw_restore_summary_duplicates: "重复",
    aw_restore_summary_invalid: "无法读取的行",
    aw_restore_summary_trashed: "回收站条目",
    aw_restore_conflicts_title: "冲突",
    aw_restore_strategy_label: "冲突策略",
    aw_restore_strategy_skip: "跳过",
    aw_restore_strategy_overwrite: "覆盖",
    aw_restore_apply: "恢复",
    aw_restore_success: "已导入 {{created}} 条新增，更新 {{updated}} 条",
    aw_restore_nothing: "按当前策略没有需要导入的条目",
    aw_restore_apply_failed: "导入未完成",
    aw_restore_clear: "放弃预览",
    aw_restore_invalid_title: "无法导入的行",
    aw_restore_invalid_row: "第 {{index}} 行：{{reason}}",
    aw_restore_locked: "导入前需要保险库就绪，请先在数据源页恢复",

    // WebDAV
    aw_webdav_title: "WebDAV 目标",
    aw_webdav_url_label: "集合地址",
    aw_webdav_url_placeholder: "https://box.oonn.me/dav",
    aw_webdav_username_label: "用户名",
    aw_webdav_password_label: "密码",
    aw_webdav_filename_label: "备份文件名",
    aw_webdav_upload: "上传",
    aw_webdav_upload_success: "已上传 {{filename}}",
    aw_webdav_upload_failed: "上传未完成",
    aw_webdav_download: "取回",
    aw_webdav_download_success: "已取回 {{filename}}",
    aw_webdav_download_failed: "无法取回该备份",
    aw_webdav_needs_target: "请先填写地址、用户名和密码",
    aw_webdav_cors_failure: "可能是 CORS、网络或认证问题",
    aw_export_ok: "完成",

    // Cloud sync: the secondary screen under settings
    aw_cloud_sync_title: "云同步",
    aw_cloud_sync_manual_title: "手动备份",
    aw_cloud_sync_diagnostics_title: "数据源",
    aw_cloud_sync_diagnostic_reason: "无法读取 · {{reason}}",
    aw_backup_body: "先选范围，再选格式，文件在本页写出",
};

export const exportZhTW: typeof exportEnUS = {
    // Page frame
    aw_export_refresh: "重新整理",
    aw_export_loading: "正在讀取保險庫與已綁定的資料來源",

    // Plaintext warning
    "authWorkers.export.plaintextWarning":
        "以文字、JSON、URI 或 CSV 匯出的檔案，任何取得它的人都能開啟，而且這些檔案本身還能產生你的驗證碼。請優先使用加密備份，並在匯入後立即刪除明文檔案",
    aw_export_plaintext_warning_title: "明文匯出有風險",
    aw_export_partition_confirm: "我明白可攜格式會遺失來源與同步資訊",

    // Sources
    aw_export_sources_title: "資料來源",
    aw_export_source_kv: "保險庫",
    aw_export_source_kv_body: "本部署自有的驗證碼",
    aw_export_source_ente: "Ente Auth",
    aw_export_source_ente_body: "唯讀，選用",
    aw_export_source_count: "{{count}} 筆",
    aw_export_source_trashed: "回收桶 {{count}} 筆",
    aw_export_source_locked: "保險庫尚未就緒，請先在資料來源頁恢復",
    aw_export_source_error: "無法讀取，請重試",
    aw_export_source_unavailable: "Ente 讀取權限仍待驗收，因此暫不提供",
    aw_export_source_unbound: "尚未綁定 Ente 帳號，這裡沒有可讀內容",
    aw_export_sources_failed: "部分資料來源讀取失敗，未計入本次匯出",

    // Scope
    aw_export_scope_title: "範圍",
    aw_export_scope_all: "全部",
    aw_export_scope_sources: "所選資料來源",
    aw_export_scope_selected: "所選項目",
    aw_export_selection_summary:
        "{{total}} 筆 · 回收桶 {{trashed}} 筆 · 未同步 {{notSynced}} 筆 · {{sources}} 個資料來源",
    aw_export_selection_empty: "目前沒有選取任何項目，還不會產生檔案",
    aw_export_select_all: "全選",
    aw_export_select_none: "全不選",
    aw_export_select_visible: "選擇項目",
    aw_export_entries_title: "項目",
    aw_export_entry_trashed: "回收桶",
    aw_export_entry_not_synced: "未同步",
    aw_export_entry_hotp: "HOTP",
    aw_export_entries_more: "另有 {{count}} 筆未顯示，仍在匯出範圍內",
    aw_export_entries_search: "搜尋項目",
    aw_export_entries_no_match: "沒有符合的項目",
    aw_export_selected_count: "已選 {{count}}",

    // Formats
    aw_export_format_title: "格式",
    aw_export_format_ente_text: "Ente 文字",
    aw_export_format_json: "JSON",
    aw_export_format_otpauth: "otpauth 連結",
    aw_export_format_csv: "CSV",
    aw_export_format_ente_encrypted: "Ente 官方加密 JSON",
    aw_export_format_authbackup: ".authbackup",
    aw_export_format_awaiting: "等待使用真實 Ente 帳號驗收，因此保持關閉",
    aw_export_format_experimental: "實驗性",
    aw_export_format_plaintext_tag: "明文",
    aw_export_format_encrypted_tag: "加密",
    aw_backup_title: "加密備份",
    aw_backup_action: "備份",
    aw_export_plaintext_ack: "我已了解",
    aw_export_run_title: "匯出",
    aw_export_run_action: "匯出",
    aw_export_run_success: "已下載 {{filename}}，共 {{count}} 筆，請妥善保管",
    aw_export_run_failed: "無法產生該檔案",
    aw_export_password_needed: "請先設定備份密碼",
    aw_export_confirm_needed: "請先勾選上方確認項",

    // Backup password
    aw_backup_password_title: "備份密碼",
    aw_backup_password_label: "密碼",
    aw_backup_password_show: "顯示",
    aw_backup_password_hide: "隱藏",
    aw_backup_password_repeat_label: "再次輸入密碼",
    aw_backup_password_too_short: "至少 {{count}} 個字元，一句話比一個詞更好",
    aw_backup_password_mismatch: "兩次輸入的密碼不一致",
    aw_backup_password_match: "兩次輸入的密碼一致",
    aw_backup_password_strength: "密碼強度",
    aw_backup_strength_weak: "弱",
    aw_backup_strength_fair: "普通",
    aw_backup_strength_good: "好",
    aw_backup_strength_strong: "強",
    aw_restore_title: "還原",
    aw_restore_file_label: "備份或匯出檔案",
    aw_restore_file_choose: "選檔案",
    aw_restore_file_16mib: "最大 16 MiB",
    aw_restore_password_label: "備份密碼",
    aw_restore_password_needed: "該檔案需要它的備份密碼",
    aw_restore_preview: "預覽",
    aw_restore_failed: "無法讀取該檔案",
    aw_restore_format: "辨識到的格式",
    aw_restore_destination: "匯入至",
    aw_restore_destination_readonly: "Ente 來源為唯讀，還原寫入本保險庫",
    aw_restore_summary_additions: "新增",
    aw_restore_summary_conflicts: "衝突",
    aw_restore_summary_duplicates: "重複",
    aw_restore_summary_invalid: "無法讀取的行",
    aw_restore_summary_trashed: "回收桶項目",
    aw_restore_conflicts_title: "衝突",
    aw_restore_strategy_label: "衝突策略",
    aw_restore_strategy_skip: "跳過",
    aw_restore_strategy_overwrite: "覆寫",
    aw_restore_apply: "還原",
    aw_restore_success: "已匯入 {{created}} 筆新增，更新 {{updated}} 筆",
    aw_restore_nothing: "依目前策略沒有需要匯入的項目",
    aw_restore_apply_failed: "匯入未完成",
    aw_restore_clear: "放棄預覽",
    aw_restore_invalid_title: "無法匯入的行",
    aw_restore_invalid_row: "第 {{index}} 行：{{reason}}",
    aw_restore_locked: "匯入前需要保險庫就緒，請先在資料來源頁恢復",

    // WebDAV
    aw_webdav_title: "WebDAV 目標",
    aw_webdav_url_label: "集合位址",
    aw_webdav_url_placeholder: "https://box.oonn.me/dav",
    aw_webdav_username_label: "使用者名稱",
    aw_webdav_password_label: "密碼",
    aw_webdav_filename_label: "備份檔案名稱",
    aw_webdav_upload: "上傳",
    aw_webdav_upload_success: "已上傳 {{filename}}",
    aw_webdav_upload_failed: "上傳未完成",
    aw_webdav_download: "取回",
    aw_webdav_download_success: "已取回 {{filename}}",
    aw_webdav_download_failed: "無法取回該備份",
    aw_webdav_needs_target: "請先填寫位址、使用者名稱和密碼",
    aw_webdav_cors_failure: "可能是 CORS、網路或認證問題",
    aw_export_ok: "完成",

    // Cloud sync: the secondary screen under settings
    aw_cloud_sync_title: "雲端同步",
    aw_cloud_sync_manual_title: "手動備份",
    aw_cloud_sync_diagnostics_title: "資料來源",
    aw_cloud_sync_diagnostic_reason: "無法讀取 · {{reason}}",
    aw_backup_body: "先選範圍，再選格式，檔案在本頁寫出",
};
