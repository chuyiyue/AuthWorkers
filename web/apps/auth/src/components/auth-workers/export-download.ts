import type { ExportFile } from "../../services/auth-workers/export/types";

/**
 * Hands a generated file to the browser's download machinery.
 *
 * The export core returns an `ExportFile` in memory and nothing else: the
 * plaintext, the password and the key never leave the tab, and there is no
 * Worker round trip to store a copy. An object URL is the only way to turn that
 * string into a download without a server, and it is revoked immediately after
 * the click so the blob does not stay reachable for the rest of the page's life.
 *
 * Returns the file name that was handed to the browser, so a caller can report
 * exactly what it downloaded instead of guessing.
 */
export const downloadExportFile = (file: ExportFile): string => {
    const url = URL.createObjectURL(
        new Blob([file.content], { type: file.mimeType }),
    );
    try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = file.filename;
        anchor.rel = "noopener";
        // Not every browser fires `click()` for a detached anchor.
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
    } finally {
        // Revoking while the download is being read is safe: the spec keeps the
        // blob alive for requests that already started from the URL.
        URL.revokeObjectURL(url);
    }
    return file.filename;
};
