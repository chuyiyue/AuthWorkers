import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import Page from "ente-accounts/pages/generate";

export default function EnteStep() {
    return (
        <EnteBindingShell>
            <Page />
        </EnteBindingShell>
    );
}
