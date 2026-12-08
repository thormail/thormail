import type { SessionStore } from './session-store.ts';

/** A token lasts a day: in its second half, the dashboard asks for a new one. */
const RENEW_BEFORE_MS = 12 * 60 * 60_000;
const CHECK_EVERY_MS = 10 * 60_000;

/** When the token stops working, from its content. Undefined when it cannot be read. */
export function expiresAt(token: string): number | undefined {
    try {
        const { exp } = JSON.parse(atob((token.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/'))) as { exp?: unknown };
        return typeof exp === 'number' ? exp * 1000 : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Renews the session while the dashboard is open, so a person who works is not sent to the sign-in after a day.
 * Only a visible tab renews: the other tabs read the new token from the storage.
 */
export class SessionRenewal {
    readonly #sessions: Pick<SessionStore, 'get' | 'update'>;
    readonly #renew: () => Promise<{ token: string }>;
    readonly #now: () => number;
    readonly #isVisible: () => boolean;
    #pending: Promise<void> | undefined;

    constructor({ sessions, renew, now = Date.now, isVisible }: {
        sessions: Pick<SessionStore, 'get' | 'update'>;
        renew: () => Promise<{ token: string }>;
        now?: () => number;
        isVisible: () => boolean;
    }) {
        this.#sessions = sessions;
        this.#renew = renew;
        this.#now = now;
        this.#isVisible = isVisible;
    }

    /** Checks now, and every few minutes. @returns A function that stops it. */
    start(): () => void {
        void this.check();
        const timer = setInterval(() => void this.check(), CHECK_EVERY_MS);
        return () => clearInterval(timer);
    }

    check(): Promise<void> {
        this.#pending ??= this.#renewIfNeeded().finally(() => { this.#pending = undefined; });
        return this.#pending;
    }

    async #renewIfNeeded(): Promise<void> {
        const session = this.#sessions.get();
        const expiry = session && expiresAt(session.token);
        if (!session || expiry === undefined || !this.#isVisible() || expiry - this.#now() > RENEW_BEFORE_MS) return;
        let token: string;
        try {
            ({ token } = await this.#renew());
        } catch {
            // A session that the server refuses is ended by the client of the API. Anything else is tried at the next check.
            return;
        }
        // Another session may have been opened or closed meanwhile.
        if (this.#sessions.get()?.token === session.token) this.#sessions.update({ token });
    }
}
