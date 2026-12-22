import { Add01Icon, ShieldKeyIcon } from "@hugeicons/core-free-icons";
import { t } from "i18next";
import React from "react";
import { AppButton, EmptyState } from "./ui";

export const VaultEmptyState: React.FC<{ onAdd: () => void }> = ({ onAdd }) => (
    <EmptyState
        icon={ShieldKeyIcon}
        title={t("aw_vault_empty_title")}
        action={
            <AppButton
                label={t("aw_vault_add_short")}
                tone="primary"
                startIcon={Add01Icon}
                onClick={onAdd}
            />
        }
    />
);
