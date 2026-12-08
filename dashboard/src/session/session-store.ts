import type { Permission, Preset } from '@thormail/shared/permissions';

/** A role of a workspace. A default role has no name: it is translated. */
export interface RoleName {
    preset: Preset | null;
    name: string | null;
}

export interface RoleRef extends RoleName {
    id: string;
}

export interface User {
    id: string;
    email: string;
    firstName: string | null;
    birthday: string | null;
    bio: string | null;
    tagline: string | null;
    workspaceId: string | null;
    workspaceName: string | null;
    /** Null when the user is in no workspace. */
    role: RoleRef | null;
    /** What the role lets the user do in the current workspace. The server checks it again. */
    permissions: readonly Permission[];
    /** Manages what all the workspaces share. */
    isOwner: boolean;
}

export interface Session {
    token: string;
    user: User;
}

// The same names as before, so an update does not close the open sessions.
const TOKEN_KEY = 'thormail_token';
const USER_KEY = 'thormail_user';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The open session. It survives a reload, and the components can follow its changes. */
export class SessionStore {
    readonly #storage: Storage;
    readonly #listeners = new Set<() => void>();
    #session: Session | undefined;

    constructor(storage: Storage) {
        this.#storage = storage;
        this.#session = this.#load();
    }

    readonly get = (): Session | undefined => this.#session;

    readonly subscribe = (listener: () => void): (() => void) => {
        this.#listeners.add(listener);
        return () => { this.#listeners.delete(listener); };
    };

    open(session: Session): void {
        this.#storage.setItem(TOKEN_KEY, session.token);
        this.#storage.setItem(USER_KEY, JSON.stringify(session.user));
        this.#change(session);
    }

    update(change: { token?: string; user?: Partial<User> }): void {
        if (!this.#session) return;
        this.open({ token: change.token ?? this.#session.token, user: { ...this.#session.user, ...change.user } });
    }

    close(): void {
        this.#storage.removeItem(TOKEN_KEY);
        this.#storage.removeItem(USER_KEY);
        this.#change(undefined);
    }

    /** The server does not accept this session any more. Another tab can already have a new one. */
    expire(): void {
        const saved = this.#load();
        if (saved && saved.token !== this.#session?.token) this.#change(saved);
        else this.close();
    }

    /** Reads again what is saved. A change of workspace in another tab does not change this one, which can have work without saving. */
    sync(): void {
        const saved = this.#load();
        const isSame = saved?.user.id === this.#session?.user.id;
        const isSamePlace = saved?.user.workspaceId === this.#session?.user.workspaceId;
        if (!isSame || (isSamePlace && saved?.token !== this.#session?.token)) this.#change(saved);
    }

    #change(session: Session | undefined): void {
        this.#session = session;
        for (const listener of this.#listeners) listener();
    }

    #load(): Session | undefined {
        const token = this.#storage.getItem(TOKEN_KEY);
        const user = this.#storage.getItem(USER_KEY);
        if (!token || !user) return undefined;
        try {
            const saved: unknown = JSON.parse(user);
            if (typeof saved !== 'object' || saved === null || !('id' in saved)) return undefined;
            // A session saved by an older version has no permissions yet: the dashboard reads them again when it opens.
            const old = saved as User;
            return { token, user: { ...old, permissions: Array.isArray(old.permissions) ? old.permissions : [], isOwner: old.isOwner === true, role: typeof old.role === 'object' ? old.role : null } };
        } catch {
            return undefined;
        }
    }
}
