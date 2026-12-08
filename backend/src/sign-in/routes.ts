import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { isObject, type JsonObject } from '@thormail/shared/json';
import { UUID } from '@thormail/shared/uuid';
import { type Request, Router } from 'express';
import type { Account } from '../auth/account.ts';
import type { Counters } from '../auth/counters.ts';
import { limitAttempts } from '../auth/limit-attempts.ts';
import type { Login } from '../auth/login.ts';
import type { Session, Sessions } from '../auth/session.ts';
import { readObject, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import type { Passkeys } from './passkeys.ts';
import type { TwoStep } from './two-step.ts';

const MAX_CODE_LENGTH = 32;

function readCode(body: JsonObject): string {
    const code = readText(body, 'code')?.trim();
    if (!code || code.length > MAX_CODE_LENGTH) throw new HttpError(400, 'two_step.wrong_code');
    return code;
}

function readChallengeId(body: JsonObject): string {
    const { challengeId } = body;
    if (typeof challengeId !== 'string' || !UUID.test(challengeId)) throw new HttpError(400, 'passkeys.expired');
    return challengeId;
}

/** The answer of the browser, which the library of WebAuthn checks in full. Here only its form. */
function readDeviceAnswer<Answer>(body: JsonObject): Answer {
    const { response } = body;
    if (!isObject(response) || typeof response.id !== 'string' || !isObject(response.response)) throw new HttpError(400, 'passkeys.not_valid');
    return response as Answer;
}

const sessionOf = (request: Request): Session => request.user as Session;

/** The ways to sign in besides the password: the second step with an app, and passkeys. Under `/api/auth`. */
export function createSignInRoutes({ counters, sessions, login, account, twoStep, passkeys }: {
    counters: Counters;
    sessions: Sessions;
    login: Login;
    account: Account;
    twoStep: TwoStep;
    passkeys: Passkeys;
}): Router {
    const router = Router();

    // The sign-in screen offers passkeys only where they work.
    router.get('/login/methods', (_request, response) => {
        response.json({ passkeys: passkeys.isAvailable });
    });
    router.post('/login/second-step', limitAttempts(counters, 'second-step', 10), async (request, response) => {
        const body = readObject(request.body);
        const ticket = readText(body, 'ticket');
        if (!ticket) throw new HttpError(401, 'two_step.expired');
        response.json(await login.finishTwoStep(ticket, readCode(body)));
    });
    router.post('/login/passkey/options', limitAttempts(counters, 'passkey-options', 20), async (_request, response) => {
        response.json(await passkeys.signInOptions());
    });
    router.post('/login/passkey', limitAttempts(counters, 'passkey', 10), async (request, response) => {
        const body = readObject(request.body);
        const userId = await passkeys.signIn({ challengeId: readChallengeId(body), response: readDeviceAnswer<AuthenticationResponseJSON>(body) });
        response.json(await login.openFor(userId));
    });

    router.get('/sign-in-methods', sessions.middleware, async (request, response) => {
        const { userId } = sessionOf(request);
        response.json({
            twoStep: await twoStep.state(userId),
            passkeys: passkeys.isAvailable ? await passkeys.list(userId) : undefined
        });
    });
    // Changing how somebody signs in needs the password: an open session that somebody else uses must not take the account.
    const confirmed = async (request: Request): Promise<Session> => {
        const session = sessionOf(request);
        await account.confirmPassword(session.userId, readText(readObject(request.body), 'password') ?? '');
        return session;
    };

    router.post('/two-step/start', sessions.middleware, async (request, response) => {
        const { userId, email } = await confirmed(request);
        response.json(await twoStep.start(userId, email));
    });
    router.post('/two-step/on', sessions.middleware, limitAttempts(counters, 'two-step-on', 10), async (request, response) => {
        response.json({ recoveryCodes: await twoStep.turnOn(sessionOf(request).userId, readCode(readObject(request.body))) });
    });
    router.post('/two-step/off', sessions.middleware, async (request, response) => {
        await twoStep.turnOff((await confirmed(request)).userId);
        response.json({ success: true });
    });
    router.post('/recovery-codes', sessions.middleware, async (request, response) => {
        response.json({ recoveryCodes: await twoStep.newRecoveryCodes((await confirmed(request)).userId) });
    });

    // The challenge belongs to the user who gave the password, so registering it needs no other proof.
    router.post('/passkeys/options', sessions.middleware, async (request, response) => {
        const { userId: id, email } = await confirmed(request);
        response.json(await passkeys.registrationOptions({ id, email }));
    });
    router.post('/passkeys', sessions.middleware, async (request, response) => {
        const body = readObject(request.body);
        await passkeys.register(sessionOf(request).userId, {
            challengeId: readChallengeId(body), response: readDeviceAnswer<RegistrationResponseJSON>(body), name: readText(body, 'name') ?? ''
        });
        response.status(201).json({ success: true });
    });
    router.delete('/passkeys/:passkeyId', sessions.middleware, async (request, response) => {
        const { passkeyId } = request.params;
        if (typeof passkeyId !== 'string' || !UUID.test(passkeyId)) throw new HttpError(404, 'passkeys.not_found');
        await passkeys.delete((await confirmed(request)).userId, passkeyId);
        response.json({ success: true });
    });

    /** Ends the sessions of every other device. This one gets a new session. */
    router.post('/sessions/end-others', sessions.middleware, async (request, response) => {
        const session = sessionOf(request);
        const sessionVersion = await account.endSessions(session.userId);
        response.json({ token: sessions.createToken({ ...session, sessionVersion }) });
    });
    return router;
}
