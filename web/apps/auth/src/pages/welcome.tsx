import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import WelcomePage from "@/components/auth-workers/WelcomePage";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <WelcomePage />
    </RequireAdminSession>
);

export default Page;
