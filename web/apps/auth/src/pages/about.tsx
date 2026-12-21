import AboutPage from "@/components/auth-workers/AboutPage";
import { RequireAdminSession } from "@/components/auth-workers/RequireAdminSession";
import React from "react";

const Page: React.FC = () => (
    <RequireAdminSession>
        <AboutPage />
    </RequireAdminSession>
);

export default Page;
