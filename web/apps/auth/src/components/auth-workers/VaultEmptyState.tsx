import { Add01Icon, ShieldKeyIcon } from "@hugeicons/core-free-icons";
import { t } from "i18next";
import React from "react";
import { AppButton, EmptyState, Footnote } from "./ui";

/**
 * First run, before there is anything to list. One action — add a code — and one
 * sentence about where the codes go, because "encrypted, in this deployment's
 * KV" is the whole reason to use this instead of the Ente app. The technical
 * detail is available on demand rather than in the way.
 *
 * Everything visible here comes from the shared empty state: the icon tile, the
 * type scale and the button are the same ones every other screen uses when it
 * has nothing to show.
 */
export const VaultEmptyState: React.FC<{ onAdd: () => void }> = ({ onAdd }) => (
    <>
        <EmptyState
            icon={ShieldKeyIcon}
            title={t("aw_vault_empty_title")}
            body={t("aw_vault_empty_body")}
            action={
                <AppButton
                    label={t("aw_vault_add_action")}
                    tone="primary"
                    startIcon={Add01Icon}
                    onClick={onAdd}
                />
            }
        />
        <Footnote>{t("aw_vault_empty_footnote")}</Footnote>
    </>
);
