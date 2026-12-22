import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import McpPage from "@/components/auth-workers/McpPage";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <McpPage />
    </RequireAdminSession>
);

export default Page;
