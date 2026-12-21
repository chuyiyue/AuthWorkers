import { HOTP, Secret, TOTP } from "otpauth";
import { Steam } from "../../steam";
import type { VaultOtp } from "./types";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const paddingByRemainder = [0, -1, 6, -1, 4, 3, -1, 1];

export function normalizeSecret(input: string): string {
    const compact = input.replace(/\s/g, "");
    if (!/^[A-Za-z2-7]+=*$/.test(compact)) {
        throw new Error(
            "Base32 secret is empty or contains an illegal character",
        );
    }
    const data = compact.replace(/=+$/, "").toUpperCase();
    const padding = paddingByRemainder[data.length % 8]!;
    if (
        padding < 0 ||
        (compact.includes("=") && compact.length !== data.length + padding)
    ) {
        throw new Error("Invalid Base32 secret length or padding");
    }
    const trailingBits = (data.length * 5) % 8;
    if (alphabet.indexOf(data.at(-1)!) & ((1 << trailingBits) - 1)) {
        throw new Error("Invalid Base32 trailing bits");
    }
    return data + "=".repeat(padding);
}

function validateOtp(otp: VaultOtp) {
    if (!["totp", "hotp", "steam"].includes(otp.type))
        throw new Error("Unsupported OTP type");
    if (!["SHA1", "SHA256", "SHA512"].includes(otp.algorithm))
        throw new Error("Unsupported OTP algorithm");
    if (!Number.isSafeInteger(otp.period) || otp.period < 1)
        throw new Error("Invalid OTP period");
    if (otp.type === "steam") {
        if (otp.digits !== 5 || otp.period !== 30 || otp.algorithm !== "SHA1") {
            throw new Error(
                "Steam requires 5 characters, a 30-second period and SHA1",
            );
        }
    } else if (otp.digits !== 6 && otp.digits !== 8) {
        throw new Error("OTP digits must be 6 or 8");
    }
    if (
        otp.type === "hotp" &&
        (!Number.isSafeInteger(otp.counter) || otp.counter! < 0)
    ) {
        throw new Error("HOTP requires a non-negative integer counter");
    }
}

export function normalizeOtp(otp: VaultOtp): VaultOtp {
    validateOtp(otp);
    return { ...otp, secret: normalizeSecret(otp.secret) };
}

export function generateOtp(otp: VaultOtp, timestamp = Date.now()): string {
    validateOtp(otp);
    const base32 = normalizeSecret(otp.secret);
    if (otp.type === "steam")
        return new Steam({ secret: base32 }).generate({ timestamp });
    const options = {
        algorithm: otp.algorithm,
        digits: otp.digits,
        secret: Secret.fromBase32(base32),
    };
    return otp.type === "hotp"
        ? new HOTP(options).generate({ counter: otp.counter! })
        : new TOTP({ ...options, period: otp.period }).generate({ timestamp });
}

const knownParams = new Set([
    "issuer",
    "secret",
    "digits",
    "period",
    "algorithm",
    "counter",
    "codeDisplay",
]);

export function parseOtpAuthUri(input: string): VaultOtp {
    const match = /^otpauth:\/\/(totp|hotp|steam)\/([^?#]+)\?([^#]+)$/i.exec(
        input.trim(),
    );
    if (!match)
        throw new Error(
            "Expected an otpauth URI with an OTP type, label and secret",
        );
    const type = match[1]!.toLowerCase() as VaultOtp["type"];
    const rawLabel = match[2]!;
    const params = new URLSearchParams(match[3]);
    let account: string;
    let labelIssuer = "";
    try {
        const separator = rawLabel.indexOf(":");
        if (separator >= 0) {
            labelIssuer = decodeURIComponent(rawLabel.slice(0, separator));
            account = decodeURIComponent(rawLabel.slice(separator + 1));
        } else {
            const label = decodeURIComponent(rawLabel);
            const issuer = params.get("issuer");
            const prefix =
                issuer && label.startsWith(issuer + ":")
                    ? issuer.length
                    : label.indexOf(":");
            if (prefix >= 0) labelIssuer = label.slice(0, prefix);
            account = label.slice(prefix + 1);
        }
    } catch {
        throw new Error("Invalid OTP label encoding");
    }
    const int = (name: string, fallback: number) => {
        const value = params.get(name);
        if (value === null) return fallback;
        if (!/^\d+$/.test(value)) throw new Error(`Invalid OTP ${name}`);
        return Number(value);
    };
    for (const name of knownParams) {
        if (params.getAll(name).length > 1)
            throw new Error(`Duplicate OTP ${name}`);
    }
    const otp: VaultOtp = {
        type,
        account,
        issuer: params.get("issuer") ?? labelIssuer,
        secret: normalizeSecret(params.get("secret") ?? ""),
        digits: int("digits", type === "steam" ? 5 : 6),
        period: int("period", 30),
        algorithm: (params.get("algorithm") ?? "SHA1")
            .toUpperCase()
            .replace(/^ALGORITHM\./, "") as VaultOtp["algorithm"],
    };
    if (type === "hotp") otp.counter = int("counter", NaN);
    const unknownParams = [...params.entries()].filter(
        ([name]) => !knownParams.has(name),
    );
    if (unknownParams.length) otp.extra = { uriParams: unknownParams };
    const rawDisplay = params.get("codeDisplay");
    if (rawDisplay !== null) {
        try {
            const display: unknown = JSON.parse(rawDisplay);
            if (
                !display ||
                typeof display !== "object" ||
                Array.isArray(display)
            )
                throw new Error();
            const { tags, pinned, note, ...rest } = display as Record<
                string,
                unknown
            >;
            if (
                Array.isArray(tags) &&
                tags.every((tag) => typeof tag === "string")
            )
                otp.tags = tags;
            else if (tags !== undefined) rest.tags = tags;
            if (typeof pinned === "boolean") otp.pinned = pinned;
            else if (pinned !== undefined) rest.pinned = pinned;
            if (typeof note === "string") otp.note = note;
            else if (note !== undefined) rest.note = note;
            if (Object.keys(rest).length)
                otp.extra = { ...otp.extra, codeDisplay: rest };
        } catch {
            throw new Error("Invalid OTP codeDisplay metadata");
        }
    }
    validateOtp(otp);
    return otp;
}

export function formatOtpAuthUri(otp: VaultOtp): string {
    validateOtp(otp);
    // Always include the separator so accounts containing colons round-trip.
    const label = `${encodeURIComponent(otp.issuer)}:${encodeURIComponent(otp.account)}`;
    const params = new URLSearchParams({
        secret: normalizeSecret(otp.secret).replace(/=+$/, ""),
        issuer: otp.issuer,
        algorithm: otp.algorithm,
        digits: String(otp.digits),
        period: String(otp.period),
    });
    if (otp.type === "hotp") params.set("counter", String(otp.counter));
    const display = {
        ...(otp.extra?.codeDisplay as Record<string, unknown> | undefined),
    };
    if (otp.tags !== undefined) display.tags = otp.tags;
    if (otp.pinned !== undefined) display.pinned = otp.pinned;
    if (otp.note !== undefined) display.note = otp.note;
    if (Object.keys(display).length)
        params.set("codeDisplay", JSON.stringify(display));
    if (Array.isArray(otp.extra?.uriParams)) {
        for (const pair of otp.extra.uriParams) {
            if (
                Array.isArray(pair) &&
                typeof pair[0] === "string" &&
                typeof pair[1] === "string" &&
                !knownParams.has(pair[0])
            ) {
                params.append(pair[0], pair[1]);
            }
        }
    }
    return `otpauth://${otp.type}/${label}?${params}`;
}

export const isDuplicateOtp = (a: VaultOtp, b: VaultOtp) =>
    a.issuer === b.issuer &&
    a.account === b.account &&
    normalizeSecret(a.secret) === normalizeSecret(b.secret);
