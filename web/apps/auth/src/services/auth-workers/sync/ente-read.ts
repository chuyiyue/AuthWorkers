import { decryptMetadataJSON } from "ente-auth-wasm";
import { publicRequestHeaders } from "ente-base/http";
import { authenticatorEntityDiffPage, getAuthenticatorKey } from "../../remote";
import { pageEnteDiff } from "./diff";
import type { VerifiedEnteSession } from "./ente";
import { decodeDiff, emptyPullCounts, type DecodedPull } from "./pull";

export async function readEnteAccount(
    session: VerifiedEnteSession,
    signal: AbortSignal,
    check: () => void,
): Promise<DecodedPull & { authenticatorKey: string | null }> {
    check();
    const request = {
        headers: { ...publicRequestHeaders(), "X-Auth-Token": session.token },
        signal,
    };
    const authenticatorKey = await getAuthenticatorKey(
        session.masterKey,
        request,
    );
    check();
    if (authenticatorKey === null)
        return {
            authenticatorKey,
            counts: emptyPullCounts(),
            records: [],
            live: [],
            failures: [],
        };

    const diff = await pageEnteDiff((sinceTime, limit) =>
        authenticatorEntityDiffPage(request, { sinceTime, limit }),
    );
    check();
    const decoded = await decodeDiff(diff, async ({ encrypted }) => {
        if (!encrypted?.header) return null;
        const data = await decryptMetadataJSON(
            {
                encryptedData: encrypted.encryptedData,
                decryptionHeader: encrypted.header,
            },
            authenticatorKey,
        );
        return typeof data === "string" ? data : null;
    });
    check();
    return { ...decoded, authenticatorKey };
}
