import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import Page from "ente-accounts/pages/two-factor/recover";

export default function EnteStep() {
    return (
        <EnteBindingShell contentWidth={420}>
            <Page />
        </EnteBindingShell>
    );
}
