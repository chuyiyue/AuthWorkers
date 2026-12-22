import CloudSyncPage from "@/components/auth-workers/CloudSyncPage";
import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <CloudSyncPage />
    </RequireAdminSession>
);

export default Page;
