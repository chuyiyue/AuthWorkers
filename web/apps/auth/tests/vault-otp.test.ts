import { Secret } from "otpauth";
import { expect, test } from "vitest";
import {
    formatOtpAuthUri,
    generateOtp,
    isDuplicateOtp,
    normalizeSecret,
    parseOtpAuthUri,
} from "../src/services/auth-workers/vault/otp";
import type { VaultOtp } from "../src/services/auth-workers/vault/types";

const otp: VaultOtp = {
    type: "totp",
    issuer: "Example",
    account: "alice:test@example.test",
    digits: 8,
    period: 30,
    algorithm: "SHA1",
    secret: Secret.fromUTF8("12345678901234567890").base32,
};

test("strictly normalizes Base32, including padding and unused bits", () => {
    expect(normalizeSecret("my \n")).toBe("MY======");
    for (const invalid of ["", "M0", "A", "MY=====", "MZ", "M=Y"]) {
        expect(() => normalizeSecret(invalid)).toThrow(/Base32/);
    }
});

test("round-trips an otpauth URI and preserves additional upstream display metadata", () => {
    const hotp: VaultOtp = {
        ...otp,
        issuer: "A:B #",
        type: "hotp",
        counter: 4,
        tags: ["work"],
        pinned: true,
        note: "fixture",
        extra: {
            codeDisplay: { trashed: false, tapCount: 2 },
            uriParams: [
                ["custom", "a"],
                ["custom", "b"],
            ],
        },
    };
    expect(parseOtpAuthUri(formatOtpAuthUri(hotp))).toEqual(hotp);
    expect(parseOtpAuthUri(formatOtpAuthUri({ ...otp, issuer: "" }))).toEqual({
        ...otp,
        issuer: "",
    });
    expect(() => parseOtpAuthUri("otpauth://hotp/a?secret=MY")).toThrow(
        "counter",
    );
    expect(() =>
        parseOtpAuthUri("otpauth://totp/a?secret=MY&period=0"),
    ).toThrow("period");
});

test("matches the ten RFC 4226 HOTP test values", () => {
    const expected = [
        "755224",
        "287082",
        "359152",
        "969429",
        "338314",
        "254676",
        "287922",
        "162583",
        "399871",
        "520489",
    ];
    expect(
        expected.map((_, counter) =>
            generateOtp({ ...otp, type: "hotp", digits: 6, counter }),
        ),
    ).toEqual(expected);
});

test("matches RFC 6238 TOTP vectors for SHA1, SHA256 and SHA512", () => {
    const timestamps = [
        59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000,
    ];
    const vectors = [
        [
            "SHA1",
            20,
            [
                "94287082",
                "07081804",
                "14050471",
                "89005924",
                "69279037",
                "65353130",
            ],
        ],
        [
            "SHA256",
            32,
            [
                "46119246",
                "68084774",
                "67062674",
                "91819424",
                "90698825",
                "77737706",
            ],
        ],
        [
            "SHA512",
            64,
            [
                "90693936",
                "25091201",
                "99943326",
                "93441116",
                "38618901",
                "47863826",
            ],
        ],
    ] as const;
    for (const [algorithm, length, expected] of vectors) {
        const seed = "1234567890".repeat(7).slice(0, length);
        const secret = Secret.fromUTF8(seed).base32;
        expect(
            timestamps.map((time) =>
                generateOtp({ ...otp, algorithm, secret }, time * 1000),
            ),
        ).toEqual(expected);
    }
    expect(generateOtp({ ...otp, period: 60 }, 59_000)).toBe(
        generateOtp({ ...otp, period: 60 }, 0),
    );
});

test("generates Steam codes and detects normalized duplicates", () => {
    const steam: VaultOtp = { ...otp, type: "steam", digits: 5 };
    expect(generateOtp(steam, 59_000)).toBe("PV9M4");
    expect(parseOtpAuthUri(formatOtpAuthUri(steam))).toEqual(steam);
    expect(
        isDuplicateOtp(otp, {
            ...otp,
            secret: " " + otp.secret.toLowerCase(),
            pinned: true,
        }),
    ).toBe(true);
    expect(isDuplicateOtp(otp, { ...otp, account: "different" })).toBe(false);
});
