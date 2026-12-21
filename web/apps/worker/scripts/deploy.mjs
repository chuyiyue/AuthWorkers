import { spawnSync } from "node:child_process";
import { base64, derivePassword, PASSWORD_ITERATIONS } from "../src/password.ts";

const { ADMIN_USERNAME = "alone", ADMIN_PASSWORD, SESSION_SECRET,
    CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, PATH, HOME } = process.env;

if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length > 1024 || !SESSION_SECRET || SESSION_SECRET !== SESSION_SECRET.trim() ||
    !CLOUDFLARE_API_TOKEN || !CLOUDFLARE_ACCOUNT_ID || ADMIN_USERNAME.length > 128 ||
    /[\r\n]/.test(ADMIN_USERNAME + SESSION_SECRET)) {
    throw new Error("Missing or invalid administrator deployment settings");
}

const salt = crypto.getRandomValues(new Uint8Array(16));
const hash = new Uint8Array(await derivePassword(ADMIN_PASSWORD, salt));
const encoded = `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${base64(salt)}$${base64(hash)}`;

function wrangler(args, input) {
    const result = spawnSync("./apps/worker/node_modules/.bin/wrangler", args, {
        input,
        // Keep the original password and session secret out of Wrangler's environment.
        env: { PATH, HOME, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CI: "true",
            WRANGLER_SEND_METRICS: "false", WRANGLER_WRITE_LOGS: "false" },
        stdio: ["pipe", "ignore", "ignore"],
    });
    if (result.status !== 0) throw new Error(`Wrangler ${args.slice(0, 2).join(" ")} failed`);
}

// Secrets first: the previous version keeps serving with them harmlessly,
// so the login-gated version never goes live without its secrets.
wrangler(["secret", "put", "ADMIN_PASSWORD_HASH"], encoded);
wrangler(["secret", "put", "SESSION_SECRET"], SESSION_SECRET);
wrangler(["deploy", "--var", `ADMIN_USERNAME:${ADMIN_USERNAME || "alone"}`]);
console.log("Worker deployment and both secret updates succeeded");
