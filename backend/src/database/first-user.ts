import { randomBytes } from 'node:crypto';
import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import { hashPassword } from '../auth/password.ts';
import { inTransaction } from '../lib/transaction.ts';
import { createWorkspace } from '../workspaces/workspace-store.ts';

/** Creates the owner of the installation and a first workspace in a database without users. */
export async function createFirstUser({ pool, logger, email, password }: {
    pool: Pool;
    logger: Logger;
    email: string | undefined;
    password: string | undefined;
}): Promise<void> {
    const { rowCount: hasUsers } = await pool.query('SELECT 1 FROM users LIMIT 1');
    if (hasUsers) return;
    if (!email) {
        logger.warn('There are no users. Set EMAIL and restart to create the first one');
        return;
    }

    const newPassword = password ?? randomBytes(12).toString('base64url');
    const passwordHash = await hashPassword(newPassword);
    await inTransaction(pool, async client => {
        // The first user is the owner of the installation, and can do everything in every workspace.
        await client.query(
            "INSERT INTO users (id, email, password_hash, status, is_owner) VALUES (uuidv7(), $1, $2, 'active', true)", [email, passwordHash]
        );
        await createWorkspace(client, 'Default');
    });
    logger.info('First user created', { email });

    // The only time that a password is printed: nobody else knows it. One that the user chose is never printed.
    if (!password) process.stdout.write(`\nFirst user: ${email}\nPassword:   ${newPassword}\nChange it after signing in.\n\n`);
}
