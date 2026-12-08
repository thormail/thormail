import type { Server as HttpServer } from 'node:http';
import type { Logger } from '@thormail/shared/logger';
import { Server } from 'socket.io';
import type { Sessions } from '../auth/session.ts';
import { HttpError } from '../http/errors.ts';

/** What can change while somebody looks at it. */
export type Topic = 'queue' | 'adapters' | 'rules' | 'templates' | 'workers' | 'packages';

/** The changes of this time are sent together, so a busy queue does not make the dashboards ask all the time. */
const INTERVAL_MS = 2_000;
const EVERYBODY = '*';

/**
 * Tells the open dashboards what changed, so they do not need to ask every few seconds. It sends only the topics and no data:
 * each dashboard asks for what it shows with its own session, and the permissions are checked there.
 */
export class LiveUpdates {
    readonly #server: Server;
    readonly #changes = new Map<string, Set<Topic>>();
    #timer: NodeJS.Timeout | undefined;

    constructor({ server, corsOrigin, sessions, logger }: {
        server: HttpServer;
        corsOrigin: string | string[];
        sessions: Pick<Sessions, 'read'>;
        logger: Logger;
    }) {
        this.#server = new Server(server, { cors: { origin: corsOrigin } });
        this.#server.use(async (socket, next) => {
            try {
                const session = await sessions.read(String(socket.handshake.auth.token ?? ''));
                if (!session) return next(new Error('auth.session_expired'));
                await socket.join([EVERYBODY, ...session.workspaceId ? [session.workspaceId] : []]);
                next();
            } catch (error) {
                if (!(error instanceof HttpError)) logger.error('Live updates not started', { error });
                next(new Error(error instanceof HttpError ? error.message : 'errors.unexpected'));
            }
        });
    }

    /** @param workspaceId Without it, the change is for everybody. */
    announce(topic: Topic, workspaceId = EVERYBODY): void {
        if (!this.#server.sockets.adapter.rooms.has(workspaceId)) return; // Nobody is looking.
        this.#changes.set(workspaceId, (this.#changes.get(workspaceId) ?? new Set()).add(topic));
        this.#timer ??= setTimeout(() => this.#send(), INTERVAL_MS).unref();
    }

    close(): void {
        clearTimeout(this.#timer);
        this.#server.disconnectSockets(true);
    }

    #send(): void {
        this.#timer = undefined;
        for (const [room, topics] of this.#changes) this.#server.to(room).emit('changed', [...topics]);
        this.#changes.clear();
    }
}
