// For the owner of the installation who lost their phone and their recovery codes, and so cannot sign in. Nobody else
// can remove their sign-in methods from the dashboard, so it is done on the server:
//   docker compose exec backend node src/reset-sign-in.ts owner@example.com
// The person then signs in with the password only, and every open session of theirs ends.
import { config } from './config/env.ts';
import { pool } from './lib/db.ts';
import { inTransaction } from './lib/transaction.ts';
import { resetSignInMethods } from './sign-in/reset.ts';

const email = process.argv[2];
if (!email) {
    console.error('Usage: node src/reset-sign-in.ts <email>');
    process.exit(1);
}
try {
    const found = await inTransaction(pool, async client => {
        const { rows: [user] } = await client.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
        if (user) await resetSignInMethods(client, user.id);
        return user !== undefined;
    });
    console.log(found ? `${email} signs in with the password only now.` : `There is no user ${email} in ${config.db.database}.`);
    process.exitCode = found ? 0 : 1;
} finally {
    await pool.end();
}
