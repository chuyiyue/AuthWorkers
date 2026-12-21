import ExportPage from "@/components/auth-workers/ExportPage";
import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <ExportPage />
    </RequireAdminSession>
);

export default Page;
