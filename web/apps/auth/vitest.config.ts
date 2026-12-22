import path from "node:path";
import { defineConfig } from "vitest/config";

// The app imports through the "@/..." alias tsconfig declares; vitest needs
// the same mapping or any test whose import chain reaches src/services
// fails to resolve it.
export default defineConfig({
    resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
