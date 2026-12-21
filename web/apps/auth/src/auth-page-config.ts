import { BrandWordmark } from "@/components/auth-workers/BrandWordmark";
import { EntePasskeyUnavailable } from "@/components/auth-workers/EnteBindingParts";
import { EnteStepSlot } from "@/components/auth-workers/EnteStepSlot";
import type { AuthPageConfig } from "ente-accounts/components/auth/AuthPageProvider";
import { decryptBox } from "ente-auth-wasm";

export const authPageConfig: AuthPageConfig = {
    decryptBox,
    Wordmark: BrandWordmark,
    recoveryKeyMnemonic: async () => {
        const { recoveryKeyMnemonic } = await import("./services/recovery-key");
        return recoveryKeyMnemonic();
    },
    // The account pages belong to the Ente binding flow, which brings its own
    // shell. Asking for a second one here would put a brand panel inside the
    // binding screen's content column and squeeze the form to a sliver.
    Shell: EnteStepSlot,
    // Handing a sign-in off to passkeys leaves this deployment for Ente
    // Accounts and expects a callback on this origin, which is not on Ente's
    // production allow-list. The flow therefore stops on our own screen that
    // says so, instead of navigating into a callback that cannot be accepted.
    // @see docs/ente-readonly.md
    passkeyPresentation: EntePasskeyUnavailable,
};
