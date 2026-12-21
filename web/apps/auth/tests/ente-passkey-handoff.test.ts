import { describe, expect, test } from "vitest";
import {
    passkeyCallbackURL,
    passkeyPollingClientPackage,
    passkeyPollingVerifyURL,
    pollPasskeyVerification,
} from "../src/services/auth-workers/ente-passkey-handoff";

const session = "b2d4b5ac-0b7f-4f2b-9e15-6f2d1f3c4a55";

describe("passkey polling hand-off", () => {
    test("targets the Accounts verify page without a callback", () => {
        const url = new URL(
            passkeyPollingVerifyURL({
                accountsURL: "https://accounts.ente.io/",
                passkeySessionID: session,
            }),
        );

        expect(url.origin).toBe("https://accounts.ente.io");
        expect(url.pathname).toBe("/passkeys/verify");
        expect(url.searchParams.get("pollOnly")).toBe("true");
        expect(url.searchParams.get("clientPackage")).toBe(
            passkeyPollingClientPackage,
        );
        expect(url.searchParams.get("passkeySessionID")).toBe(session);
        // Accounts sets unknownRedirect when the polling branch carries these.
        expect(url.searchParams.has("redirect")).toBe(false);
        expect(url.searchParams.has("recover")).toBe(false);
        expect(url.hash).toBe("");
    });

    test("keeps a self-hosted Accounts path prefix", () => {
        const url = new URL(
            passkeyPollingVerifyURL({
                accountsURL: "https://accounts.example.org/accounts/",
                passkeySessionID: session,
            }),
        );

        expect(url.pathname).toBe("/accounts/passkeys/verify");
    });

    test("refuses an Accounts URL that is not http", () => {
        expect(() =>
            passkeyPollingVerifyURL({
                accountsURL: "ente://accounts",
                passkeySessionID: session,
            }),
        ).toThrow(/http/);
    });

    test("names the callback this deployment cannot receive", () => {
        expect(passkeyCallbackURL("https://auth.oonn.me")).toBe(
            "https://auth.oonn.me/passkeys/finish",
        );
    });
});

describe("pollPasskeyVerification", () => {
    test("returns the sealed response once Accounts verified the session", async () => {
        const result = await pollPasskeyVerification(session, async () => ({
            id: 1,
            encryptedToken: "synthetic",
        }));

        expect(result).toEqual({
            status: "verified",
            response: { id: 1, encryptedToken: "synthetic" },
        });
    });

    test("stays pending while Accounts has not verified the session", async () => {
        await expect(
            pollPasskeyVerification(session, async () => undefined),
        ).resolves.toEqual({ status: "pending" });
    });

    test("reports expiry and other failures separately", async () => {
        const expiry = Object.assign(new Error("gone"), {
            name: "session_expired",
        });
        await expect(
            pollPasskeyVerification(session, async () => {
                throw expiry;
            }),
        ).resolves.toEqual({ status: "expired" });

        await expect(
            pollPasskeyVerification(session, async () => {
                throw new Error("offline");
            }),
        ).resolves.toEqual({ status: "failed" });
    });
});
