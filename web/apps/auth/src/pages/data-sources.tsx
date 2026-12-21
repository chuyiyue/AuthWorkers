import DataSourcesPage from "@/components/auth-workers/DataSourcesPage";
import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <DataSourcesPage />
    </RequireAdminSession>
);

export default Page;
