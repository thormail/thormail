import bcrypt from 'bcryptjs';

const COST = 10;
const REQUIRED = [/.{8}/s, /[A-Z]/, /[a-z]/, /[0-9]/, /[\p{P}\p{S}]/u];

/** Compared when the user does not exist, so both cases take the same time. */
const nobody = bcrypt.hash('nobody', COST);

/** bcrypt only reads the first 72 bytes, so a longer password would be the same as its beginning. */
const MAX_BYTES = 72;
/** Longer is not a password, and hashing it would block the process. */
const MAX_TRIED_LENGTH = 1_024;

export const isStrongPassword = (password: string) =>
    Buffer.byteLength(password) <= MAX_BYTES && REQUIRED.every(expression => expression.test(password));

export const hashPassword = (password: string) => bcrypt.hash(password, COST);

export async function isPassword(password: string, hash: string | undefined): Promise<boolean> {
    if (password.length > MAX_TRIED_LENGTH) {
        await bcrypt.compare('', await nobody); // The same time as a wrong password.
        return false;
    }
    return await bcrypt.compare(password, hash ?? await nobody) && hash !== undefined;
}
