import type { LiveConnection } from '../data/live-connection.ts';
import type { QueryCache } from '../data/query-cache.ts';
import type { SessionStore } from './session-store.ts';

/** Opens the live connection with each session, and never shows the data of one user or workspace to another. */
export function followSession({ sessions, queries, live }: {
    sessions: SessionStore;
    queries: Pick<QueryCache, 'clear'>;
    live: Pick<LiveConnection, 'open' | 'close'>;
}): void {
    const read = () => {
        const session = sessions.get();
        return { token: session?.token, owner: session && `${session.user.id}:${session.user.workspaceId}` };
    };
    let current = read();
    if (current.token) void live.open();
    sessions.subscribe(() => {
        const previous = current;
        current = read();
        if (current.token === previous.token) return;
        // With a new password the session is another one, and the data on the screen is the same.
        if (current.owner !== previous.owner) queries.clear();
        live.close();
        if (current.token) void live.open();
    });
}
