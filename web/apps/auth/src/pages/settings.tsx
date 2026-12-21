import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import SettingsPage from "@/components/auth-workers/SettingsPage";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <SettingsPage />
    </RequireAdminSession>
);

export default Page;
