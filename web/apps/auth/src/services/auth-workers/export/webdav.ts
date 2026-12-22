import { previewRestore } from "./restore";
import type { ExportEntry, ExportFile } from "./types";
import { maxBackupFileBytes } from "./validation";

export interface WebDavTarget {
    url: string;
    username: string;
    password: string;
}

export const folderWebDavUrl = "https://box.oonn.me/dav";

const retryable = new Set([408, 500, 502, 503, 504]);
const maxAttempts = 3;

export function webDavCollectionUrl(value: string): URL {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new Error("Enter a valid HTTPS WebDAV collection URL");
    }
    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
    ) {
        throw new Error(
            "Enter an HTTPS WebDAV collection URL with credentials in separate fields",
        );
    }
    return url;
}

async function transfer<T>(
    target: WebDavTarget,
    filename: string,
    method: "PUT" | "GET",
    handle: (response: Response) => Promise<T>,
    file?: ExportFile,
): Promise<T> {
    const url = webDavCollectionUrl(target.url);
    if (
        !/^[\p{L}\p{N}_. -]{1,240}$/u.test(filename) ||
        filename === "." ||
        filename === ".."
    ) {
        throw new Error("Enter a single WebDAV backup filename");
    }
    if (target.username.includes(":"))
        throw new Error("WebDAV usernames cannot contain a colon");
    url.pathname =
        url.pathname.replace(/\/+$/u, "") + "/" + encodeURIComponent(filename);
    const credentials = new TextEncoder().encode(
        target.username + ":" + target.password,
    );
    const headers = new Headers({
        Authorization:
            "Basic " +
            btoa(
                Array.from(credentials, (byte) =>
                    String.fromCharCode(byte),
                ).join(""),
            ),
    });
    credentials.fill(0);
    if (file) {
        headers.set("Content-Type", file.mimeType);
        headers.set("If-None-Match", "*");
    }
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const signal = AbortSignal.timeout(10_000);
        let response: Response;
        try {
            response = await fetch(url, {
                method,
                headers,
                body: file?.content,
                signal,
                credentials: "omit",
                redirect: "error",
                cache: "no-store",
                referrerPolicy: "no-referrer",
            });
        } catch {
            // Browser fetch also reports CORS and blocked redirects as network errors.
            throw new Error(
                signal.aborted
                    ? "WebDAV request timed out; check the remote file before retrying"
                    : "WebDAV endpoint unreachable, blocked by CORS, or redirected; check the target URL",
            );
        }
        if (response.ok && response.status !== 206) return handle(response);
        await response.body?.cancel();
        const status = response.status;
        if (status === 412 && method === "PUT") {
            throw new Error(
                "WebDAV backup already exists or a prior attempt completed; verify the remote file",
            );
        }
        if (
            !retryable.has(status) ||
            response.headers.has("Retry-After") ||
            attempt === maxAttempts
        ) {
            throw new Error(
                `WebDAV ${method} failed (HTTP ${status}, ${attempt} attempt(s))`,
            );
        }
        await new Promise((resolve) =>
            setTimeout(resolve, 500 * 2 ** (attempt - 1)),
        );
    }
    throw new Error("WebDAV retry limit reached");
}

export async function uploadWebDavBackup(
    target: WebDavTarget,
    file: ExportFile,
) {
    if (
        file.content.length > maxBackupFileBytes ||
        new TextEncoder().encode(file.content).length > maxBackupFileBytes
    ) {
        throw new Error("Backup exceeds the 16 MiB file limit");
    }
    return transfer(
        target,
        file.filename,
        "PUT",
        async (response) => {
            await response.body?.cancel();
            return file.filename;
        },
        file,
    );
}

export async function downloadWebDavBackup(
    target: WebDavTarget,
    filename: string,
) {
    return transfer(target, filename, "GET", async (response) => {
        if (
            Number(response.headers.get("Content-Length")) > maxBackupFileBytes
        ) {
            await response.body?.cancel();
            throw new Error("Backup exceeds the 16 MiB file limit");
        }
        if (!response.body) return "";
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let bytes = 0;
        const parts: string[] = [];
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                bytes += value.byteLength;
                if (bytes > maxBackupFileBytes)
                    throw new Error("Backup exceeds the 16 MiB file limit");
                parts.push(decoder.decode(value, { stream: true }));
            }
            parts.push(decoder.decode());
            return parts.join("");
        } finally {
            await reader.cancel().catch(() => undefined);
            reader.releaseLock();
        }
    });
}

export async function previewWebDavRestore(
    target: WebDavTarget,
    filename: string,
    existing: readonly ExportEntry[],
    options?: Parameters<typeof previewRestore>[2],
) {
    return previewRestore(
        await downloadWebDavBackup(target, filename),
        existing,
        options,
    );
}
