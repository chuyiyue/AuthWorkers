import { EnteBindingShell } from "@/components/auth-workers/EnteBindingShell";
import Page from "ente-accounts/pages/credentials";

export default function EnteStep() {
    return (
        <EnteBindingShell contentWidth={420}>
            <Page />
        </EnteBindingShell>
    );
}
