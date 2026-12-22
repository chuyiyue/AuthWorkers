import { prettyFormatCode } from "@/utils/format";
import { ButtonBase, Snackbar, type SxProps, type Theme } from "@mui/material";
import { t } from "i18next";
import React, { useState } from "react";

type CopyKind = "current" | "next";

export const useCodeCopy = () => {
    const [feedback, setFeedback] = useState<{ message: string }>();

    const copy = async (value: string, kind: CopyKind) => {
        try {
            await navigator.clipboard.writeText(value);
            setFeedback({
                message: t(
                    kind === "current" ? "aw_copied_current" : "aw_copied_next",
                ),
            });
        } catch {
            setFeedback({ message: t("auth_copy_code_failed") });
        }
    };

    return {
        copy,
        feedback: feedback && (
            <Snackbar
                key={feedback.message}
                open
                autoHideDuration={1500}
                onClose={(_, reason) => {
                    if (reason !== "clickaway") setFeedback(undefined);
                }}
                message={feedback.message}
                slotProps={{ content: { role: "status" } }}
            />
        ),
    };
};

export const CodeCopy: React.FC<{
    value: string;
    kind?: CopyKind;
    copy: (value: string, kind: CopyKind) => Promise<void>;
    sx?: SxProps<Theme>;
}> = ({ value, kind = "current", copy, sx = [] }) =>
    value ? (
        <ButtonBase
            aria-label={t(
                kind === "current" ? "aw_copy_current" : "aw_copy_next",
            )}
            onClick={() => void copy(value, kind)}
            sx={[
                {
                    borderRadius: 1,
                    whiteSpace: "nowrap",
                    fontVariantNumeric: "tabular-nums",
                    "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
                    "&.Mui-focusVisible": { outline: "2px solid currentColor" },
                    ...(kind === "next" && {
                        fontSize: 12,
                        color: "text.muted",
                        gap: 0.5,
                    }),
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {kind === "next" && t("aw_vault_next_code_short")}
            <span data-demo-mask>{prettyFormatCode(value)}</span>
        </ButtonBase>
    ) : null;
