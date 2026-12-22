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
                    // The next code is text, not a control: the label sits over
                    // the digits and both are muted, so the current code stays
                    // the one figure the card is about. No surface, no shadow.
                    ...(kind === "next" && {
                        flexDirection: "column",
                        alignItems: "flex-end",
                        textAlign: "right",
                        px: 0.5,
                        py: 0.25,
                        fontSize: 13.5,
                        lineHeight: 1.2,
                        color: "text.faint",
                        gap: "1px",
                        "& > [data-demo-label]": {
                            fontSize: 11,
                            fontWeight: 500,
                            lineHeight: "14px",
                        },
                        "& > [data-demo-mask]": {
                            fontSize: 14,
                            fontWeight: 600,
                            color: "text.muted",
                        },
                    }),
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {kind === "next" && (
                <span data-demo-label>{t("aw_vault_next_code_short")}</span>
            )}
            <span data-demo-mask>{prettyFormatCode(value)}</span>
        </ButtonBase>
    ) : null;
