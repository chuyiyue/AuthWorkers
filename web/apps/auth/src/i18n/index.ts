import type { Resource } from "i18next";
import { enUS } from "./enUS";
import { zhCN } from "./zhCN";
import { zhTW } from "./zhTW";

/**
 * Text added by this project on top of upstream's shared locale files.
 *
 * Upstream translations are Crowdin-owned: editing `web/packages/base/locales`
 * would be overwritten by the next sync. These three dictionaries are merged
 * into the i18next store at startup instead, keyed by locale, so no shared file
 * is touched. Only simplified Chinese, traditional Chinese and English are
 * maintained; anything missing falls back to English, and
 * `docs/ui-notes.md` lists what is still untranslated.
 */
export const authWorkersResources: Resource = {
    "en-US": { translation: enUS },
    "zh-CN": { translation: zhCN },
    "zh-TW": { translation: zhTW },
};
