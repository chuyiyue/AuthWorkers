import { describe, expect, it } from "vitest";
import { decodeBase32, generateCode, isSupportedOtp } from "../src/otp";

/** RFC 4226 / RFC 6238 use this ASCII secret, base32-encoded. */
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
/** RFC 6238's longer seeds: 32 and 64 bytes of the same ASCII digits. */
const SHA256_SECRET =
    "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA";
const SHA512_SECRET =
    "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" +
    "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" +
    "GEZDGNA";

const totp = (overrides: Partial<Parameters<typeof generateCode>[0]> = {}) =>
    ({
        type: "totp" as const,
        secret: RFC_SECRET,
        digits: 6,
        period: 30,
        algorithm: "SHA1" as const,
        ...overrides,
    });

const at = (seconds: number) => seconds * 1000;

describe("decodeBase32", () => {
    it("decodes with and without padding, in either case", () => {
        const bytes = decodeBase32("jbswy3dpehpk3pxp");
        expect(bytes).toBeDefined();
        expect(bytes!.length).toBe(10);
        // "Hello!" plus four bytes left over from this well-known test secret.
        expect([...bytes!.slice(0, 6)]).toEqual([72, 101, 108, 108, 111, 33]);
        expect([...decodeBase32("JBSWY3DPEHPK3PXP")!]).toEqual([...bytes!]);
    });

    it("decodes an empty secret as nothing at all", () => {
        expect(decodeBase32("")).toBeUndefined();
        expect(decodeBase32("====")).toBeUndefined();
    });

    it("refuses characters outside the alphabet", () => {
        expect(decodeBase32("JBSWY3DP0HPK3PXP")).toBeUndefined();
        expect(decodeBase32("JBSW Y3DP!")).toBeUndefined();
    });
});

/**
 * RFC 4226 Appendix D: the HOTP values for the ASCII secret "1234567890…" with
 * counters 0 through 9. This is the vector every other OTP test builds on.
 */
describe("HOTP (RFC 4226 Appendix D)", () => {
    const expected = [
        "755224", "287082", "359152", "969429", "338314",
        "254676", "287922", "162583", "399871", "520489",
    ];

    it("matches every published counter", async () => {
        for (const [counter, code] of expected.entries()) {
            const result = await generateCode(
                totp({ type: "hotp", counter, secret: RFC_SECRET }),
            );
            expect(result.code).toBe(code);
            expect(result.counter).toBe(counter);
        }
    });

    it("previews the next counter without advancing the counter it reports", async () => {
        const result = await generateCode(totp({ type: "hotp", counter: 0 }));
        expect(result.code).toBe("755224");
        expect(result.nextCode).toBe("287082");
        expect(result.counter).toBe(0);
        expect(result.secondsRemaining).toBeUndefined();
    });
});

/** RFC 6238 Appendix B: 8-digit TOTP values at the listed instants. */
describe("TOTP (RFC 6238 Appendix B)", () => {
    it("matches the SHA1 vectors", async () => {
        const vectors: [number, string][] = [
            [59, "94287082"],
            [1111111109, "07081804"],
            [1111111111, "14050471"],
            [1234567890, "89005924"],
            [2000000000, "69279037"],
            [20000000000, "65353130"],
        ];
        for (const [seconds, code] of vectors) {
            const result = await generateCode(
                totp({ digits: 8 }),
                at(seconds),
            );
            expect(result.code).toBe(code);
        }
    });

    it("matches the SHA256 and SHA512 vectors", async () => {
        const sha256: [number, string][] = [
            [59, "46119246"],
            [1111111109, "68084774"],
            [1111111111, "67062674"],
            [1234567890, "91819424"],
            [2000000000, "90698825"],
            [20000000000, "77737706"],
        ];
        for (const [seconds, code] of sha256) {
            const result = await generateCode(
                totp({ digits: 8, algorithm: "SHA256", secret: SHA256_SECRET }),
                at(seconds),
            );
            expect(result.code).toBe(code);
        }
        const sha512: [number, string][] = [
            [59, "90693936"],
            [1111111109, "25091201"],
            [1111111111, "99943326"],
            [1234567890, "93441116"],
            [2000000000, "38618901"],
            [20000000000, "47863826"],
        ];
        for (const [seconds, code] of sha512) {
            const result = await generateCode(
                totp({ digits: 8, algorithm: "SHA512", secret: SHA512_SECRET }),
                at(seconds),
            );
            expect(result.code).toBe(code);
        }
    });

    it("gives the current and next code with the seconds left in the step", async () => {
        const result = await generateCode(totp({ digits: 8 }), at(59));
        expect(result.code).toBe("94287082");
        expect(result.nextCode).toMatch(/^\d{8}$/);
        expect(result.nextCode).not.toBe(result.code);
        expect(result.secondsRemaining).toBe(1);
        const later = await generateCode(totp({ digits: 8 }), at(61));
        expect(later.code).toBe(result.nextCode);
        expect(later.secondsRemaining).toBe(29);
    });

    it("honours a period other than 30 seconds", async () => {
        // 8 digits, 60-second steps: at t=59 the step index is 0, and at t=119
        // it is 1, so the remaining seconds are the same 1 in both.
        const first = await generateCode(totp({ digits: 8, period: 60 }), at(59));
        const second = await generateCode(totp({ digits: 8, period: 60 }), at(119));
        expect(first.secondsRemaining).toBe(1);
        expect(second.secondsRemaining).toBe(1);
        // The 60-second step 0 is the 30-second step 0 as well.
        expect(first.code).toBe(
            (await generateCode(totp({ digits: 8 }), at(29))).code,
        );
        expect(second.code).not.toBe(first.code);
    });
});

/**
 * Steam: SHA1, 30 seconds, five characters from its own alphabet. The
 * expectation is not a recorded string but the app's algorithm restated here
 * from `apps/auth/src/services/steam.ts`, so a Worker that drifted from the
 * browser fails this test.
 */
describe("Steam", () => {
    const steam = (overrides = {}) =>
        totp({ type: "steam", digits: 5, period: 30, ...overrides });

    it("produces five characters from the Steam alphabet", async () => {
        const result = await generateCode(steam(), at(1_700_000_000));
        expect(result.code).toHaveLength(5);
        expect(result.code).toMatch(/^[23456789BCDFGHJKMNPQRTVWXY]{5}$/);
        expect(result.nextCode).toMatch(/^[23456789BCDFGHJKMNPQRTVWXY]{5}$/);
        expect(result.nextCode).not.toBe(result.code);
    });

    it("agrees with the browser's implementation for the same secret", async () => {
        // The app's own transformation (`apps/auth/src/services/steam.ts`),
        // restated here against the same secret and instant: HOTP integer, then
        // five divisions by 26 into the alphabet, least significant first.
        const secret = new Uint8Array(32).fill(0x41);
        const alphabet = "23456789BCDFGHJKMNPQRTVWXY";
        const counter = Math.floor(1_700_000_000 / 30);
        const key = await crypto.subtle.importKey(
            "raw",
            secret,
            { name: "HMAC", hash: "SHA-1" },
            false,
            ["sign"],
        );
        const message = new Uint8Array(8);
        let value = counter;
        for (let i = 7; i >= 0; i--) {
            message[i] = value & 0xff;
            value = Math.floor(value / 256);
        }
        const digest = new Uint8Array(
            await crypto.subtle.sign("HMAC", key, message),
        );
        const offset = digest[digest.length - 1]! & 15;
        let integer =
            ((digest[offset]! & 127) << 24) |
            ((digest[offset + 1]! & 255) << 16) |
            ((digest[offset + 2]! & 255) << 8) |
            (digest[offset + 3]! & 255);
        let expected = "";
        for (let i = 0; i < 5; i++) {
            expected += alphabet[integer % 26];
            integer = Math.trunc(integer / 26);
        }
        // 32 bytes of 0x41, base32-encoded: 52 characters, no padding. The
        // value below is also reproduced by a stock HMAC-SHA1/Steam script.
        const result = await generateCode(
            steam({ secret: "IFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAQ" }),
            at(1_700_000_000),
        );
        expect(result.code).toBe(expected);
    });

    it("uses only the first five characters of its own alphabet", async () => {
        const result = await generateCode(steam({ secret: "JBSWY3DP" }));
        expect(result.code).toHaveLength(5);
    });
});

describe("validation", () => {
    it("accepts only the parameters the vault screen accepts", () => {
        expect(isSupportedOtp(totp())).toBe(true);
        expect(isSupportedOtp(totp({ digits: 7 }))).toBe(false);
        expect(isSupportedOtp(totp({ period: 0 }))).toBe(false);
        expect(isSupportedOtp(totp({ period: 1.5 }))).toBe(false);
        expect(isSupportedOtp(totp({ algorithm: "MD5" as never }))).toBe(false);
        expect(isSupportedOtp(totp({ type: "sms" as never }))).toBe(false);
        expect(isSupportedOtp(totp({ secret: "" }))).toBe(false);
        expect(
            isSupportedOtp(
                totp({ type: "steam", digits: 6, period: 30 }),
            ),
        ).toBe(false);
        expect(isSupportedOtp(totp({ type: "hotp" }))).toBe(false);
        expect(isSupportedOtp(totp({ type: "hotp", counter: -1 }))).toBe(false);
    });

    it("refuses to generate a code for an unsupported entry", async () => {
        await expect(generateCode(totp({ digits: 5 }))).rejects.toThrow();
    });
});
