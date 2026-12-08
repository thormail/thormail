import type { JsonObject } from '@thormail/shared/json';
import { Router } from 'express';
import { readObject, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import type { Account } from './account.ts';
import type { Counters } from './counters.ts';
import { limitAttempts } from './limit-attempts.ts';
import type { Login } from './login.ts';
import { isStrongPassword } from './password.ts';
import type { PasswordReset } from './password-reset.ts';
import type { Session, Sessions } from './session.ts';

const MAX_SHORT_TEXT = 255;

/** Nobody has a longer address, and it is part of the key that counts the failures. */
function readEmail(body: JsonObject): string | undefined {
    const email = readText(body, 'email');
    return email && email.length <= MAX_SHORT_TEXT ? email : undefined;
}

function readNewPassword(body: JsonObject, missing: string): string {
    const password = readText(body, 'newPassword');
    if (!password) throw new HttpError(400, missing);
    if (!isStrongPassword(password)) throw new HttpError(400, 'auth.error_password_policy');
    return password;
}

function readShortText(body: JsonObject, name: string): string | null {
    const text = readText(body, name) ?? null;
    if (text && text.length > MAX_SHORT_TEXT) throw new HttpError(400, `"${name}" is too long`);
    return text;
}

function readDate(body: JsonObject, name: string): string | null {
    const text = readText(body, name);
    if (!text) return null;
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) throw new HttpError(400, `"${name}" is not a valid date`);
    return date.toISOString().slice(0, 10);
}

/** The error texts are keys that the dashboard translates. */
export function createAuthRoutes({ counters, sessions, login, passwordReset, account }: {
    counters: Counters;
    sessions: Sessions;
    login: Login;
    passwordReset: PasswordReset;
    account: Account;
}): Router {
    const router = Router();

    router.post('/login', limitAttempts(counters, 'login', 5), async (request, response) => {
        const body = readObject(request.body);
        const email = readEmail(body);
        const password = readText(body, 'password');
        if (!email || !password) throw new HttpError(400, 'auth.email_required');
        response.json(await login.open(email, password));
    });

    router.post('/forgot-password', limitAttempts(counters, 'forgot-password', 3), (request, response) => {
        const email = readEmail(readObject(request.body));
        if (!email) throw new HttpError(400, 'auth.error_email_required');
        passwordReset.request(email);
        response.json({ success: true, message: 'auth.recovery_sent' });
    });

    router.post('/reset-password', limitAttempts(counters, 'reset-password', 5), async (request, response) => {
        const body = readObject(request.body);
        const email = readEmail(body);
        const code = String(body.otp ?? '');
        const newPassword = readNewPassword(body, 'auth.reset_password_missing_fields');
        if (!email || !code) throw new HttpError(400, 'auth.reset_password_missing_fields');
        if (!await passwordReset.finish({ email, code, newPassword })) throw new HttpError(400, 'auth.reset_password_invalid_otp');
        response.json({ success: true, message: 'auth.reset_password_success' });
    });

    router.post('/change-password', sessions.middleware, limitAttempts(counters, 'change-password', 10), async (request, response) => {
        const body = readObject(request.body);
        const currentPassword = readText(body, 'currentPassword');
        const newPassword = readNewPassword(body, 'auth.error_password_required');
        if (!currentPassword) throw new HttpError(400, 'auth.error_password_required');
        const session = request.user as Session;
        const sessionVersion = await account.changePassword(session.userId, { currentPassword, newPassword });
        response.json({ success: true, message: 'auth.password_changed', token: sessions.createToken({ ...session, sessionVersion }) });
    });

    router.post('/renew', sessions.middleware, (request, response) => {
        response.json({ token: sessions.renew(request.user as Session) });
    });

    router.get('/me', sessions.middleware, async (request, response) => {
        response.json({ user: await account.me(request.user as Session) });
    });
    router.put('/profile', sessions.middleware, async (request, response) => {
        const body = readObject(request.body);
        const user = await account.updateProfile(request.user as Session, {
            firstName: readShortText(body, 'firstName'),
            birthday: readDate(body, 'birthday'),
            bio: readText(body, 'bio') ?? null,
            tagline: readShortText(body, 'tagline')
        });
        response.json({ success: true, user });
    });
    return router;
}
