/**
 * How strong a backup password looks, for the hint under the field.
 *
 * Argon2id does the real work; what this has to catch is a user typing "123456"
 * and believing the file is protected. Kept out of the component file so the
 * rule can be unit tested without rendering anything, and so the four buckets
 * and their labels stay in one place.
 *
 * Four buckets, weighted by length first, because length is what actually
 * raises the guessing cost, then by how many character classes are used.
 */
export const strengthLabels = [
    "aw_backup_strength_weak",
    "aw_backup_strength_fair",
    "aw_backup_strength_good",
    "aw_backup_strength_strong",
] as const;

export const minBackupPasswordLength = 8;

export const passwordScore = (password: string): 0 | 1 | 2 | 3 => {
    // A password shorter than the minimum is "short", which the field says in
    // its own helper text; the score itself only describes the buckets above
    // the minimum.
    const classes = [/[a-z]/u, /[A-Z]/u, /\d/u, /[^\p{L}\p{N}]/u].filter((re) =>
        re.test(password),
    ).length;
    const long = password.length >= 16;
    if (password.length >= 24 || (long && classes >= 2)) return 3;
    if (long || (password.length >= 12 && classes >= 2)) return 2;
    return 1;
};
