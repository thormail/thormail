import type { PoolClient } from 'pg';
import { removeTwoStep } from './two-step.ts';

/**
 * Removes every way to sign in but the password, and ends the sessions: for somebody who lost their phone, or whose
 * account somebody else used. In the transaction of the caller.
 */
export async function resetSignInMethods(client: PoolClient, userId: string): Promise<void> {
    await removeTwoStep(client, userId);
    await client.query('DELETE FROM passkeys WHERE user_id = $1', [userId]);
    await client.query('UPDATE users SET session_version = session_version + 1, updated_at = NOW() WHERE id = $1', [userId]);
}
