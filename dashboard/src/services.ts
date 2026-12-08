import { createContext, use, useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ApiClient, type Query } from './api/client.ts';
import { LiveConnection } from './data/live-connection.ts';
import { QueryCache, type QueryState, type Topic } from './data/query-cache.ts';
import { followSession } from './session/follow-session.ts';
import { SessionRenewal } from './session/session-renewal.ts';
import { type Session, SessionStore } from './session/session-store.ts';

interface Services {
    api: ApiClient;
    sessions: SessionStore;
    queries: QueryCache;
    live: LiveConnection;
}

function readApiBase(): string {
    const { apiBase } = JSON.parse(document.getElementById('config')?.textContent ?? '{}') as { apiBase?: string };
    return apiBase ?? '';
}

/** Creates the parts that all the screens use, and connects them. */
export function createServices(): Services {
    const baseUrl = readApiBase();
    const sessions = new SessionStore(window.localStorage);
    const getToken = () => sessions.get()?.token;
    const queries = new QueryCache(() => document.visibilityState === 'visible');
    const api = new ApiClient({ baseUrl, getToken, onSessionEnd: () => sessions.expire() });
    const live = new LiveConnection({ url: baseUrl ? new URL(baseUrl).origin : window.location.origin, getToken, queries });

    followSession({ sessions, queries, live });
    const renewal = new SessionRenewal({
        sessions, renew: () => api.post<{ token: string }>('/api/auth/renew'), isVisible: () => document.visibilityState === 'visible'
    });
    renewal.start();
    // Another tab signed out, or somebody else signed in there.
    window.addEventListener('storage', () => sessions.sync());
    document.addEventListener('visibilitychange', () => {
        queries.resume();
        // A computer that slept may come back near the end of the session.
        void renewal.check();
    });
    return { api, sessions, queries, live };
}

export const ServicesContext = createContext<Services | undefined>(undefined);

export function useServices(): Services {
    const services = use(ServicesContext);
    if (!services) throw new Error('The services are missing');
    return services;
}

export function useSession(): Session | undefined {
    const { sessions } = useServices();
    return useSyncExternalStore(sessions.subscribe, sessions.get);
}

/** An answer of the server, always up to date while it is on the screen. */
export function useServerData<Data>(path: string, { topics, query }: { topics: readonly Topic[]; query?: Query }): QueryState<Data> & { retry: () => void } {
    const { api, queries } = useServices();
    const key = JSON.stringify([path, query]);
    const topicList = topics.join();
    const subscribe = useCallback((onChange: () => void) => queries.watch(key, {
        topics: topicList.split(',') as Topic[],
        load: () => api.get(path, (JSON.parse(key) as [string, Query?])[1] ?? {}),
        onChange
    }), [api, queries, key, path, topicList]);
    const state = useSyncExternalStore(subscribe, () => queries.read<Data>(key));
    return { ...state, retry: () => queries.invalidate(topics) };
}

/**
 * An answer that is asked once, each time that it is opened. For what is edited, because an older answer could be saved over
 * the newer one, and for what is large and does not change.
 */
export function useFreshData<Data>(path: string): QueryState<Data> & { retry: () => void } {
    const { api } = useServices();
    const [state, setState] = useState<QueryState<Data>>({ data: undefined, error: undefined });
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const closing = new AbortController();
        const show = (next: QueryState<Data>) => { if (!closing.signal.aborted) setState(next); };
        api.get<Data>(path, {}, closing.signal).then(data => show({ data, error: undefined }), (error: unknown) => show({ data: undefined, error }));
        return () => closing.abort();
    }, [api, path, attempt]);
    return { ...state, retry: () => setAttempt(attempt + 1) };
}

/** False while the server cannot tell what changed. */
export function useIsLive(): boolean {
    const { live } = useServices();
    return useSyncExternalStore(live.subscribe, live.isConnected);
}
