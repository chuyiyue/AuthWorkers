import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import VaultPage from "@/components/auth-workers/VaultPage";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <VaultPage />
    </RequireAdminSession>
);

export default Page;
