const TIMEOUT_MS = 30_000;

/** An answer that is not a success. `message` can be a key of the translations. */
export class ApiError extends Error {
    /** 0 when there was no answer. */
    readonly status: number;
    readonly details: Record<string, unknown>;

    constructor(status: number, message: string, details: Record<string, unknown> = {}) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

export type Query = Record<string, string | number | undefined>;

interface ApiClientOptions {
    /** Empty when the API has the same address as the dashboard. */
    baseUrl: string;
    getToken: () => string | undefined;
    /** Called when the server does not accept the session that was sent. */
    onSessionEnd: () => void;
    fetch?: typeof globalThis.fetch;
}

export class ApiClient {
    readonly #options: ApiClientOptions;

    constructor(options: ApiClientOptions) {
        this.#options = options;
    }

    /** The complete address, to use it outside of the dashboard. */
    addressOf(path: string): string {
        return `${this.#options.baseUrl || window.location.origin}${path}`;
    }

    get<Answer>(path: string, query: Query = {}, signal?: AbortSignal): Promise<Answer> {
        const values = Object.entries(query).filter(([, value]) => value !== undefined).map(([name, value]) => [name, String(value)]);
        const search = new URLSearchParams(values).toString();
        return this.#request('GET', search ? `${path}?${search}` : path, { signal });
    }

    /** @param options.timeoutMs For the few actions that need more time than the rest. */
    post<Answer>(path: string, body: object = {}, options: { timeoutMs?: number } = {}): Promise<Answer> {
        return this.#request('POST', path, { body, ...options });
    }

    put<Answer>(path: string, body: object): Promise<Answer> {
        return this.#request('PUT', path, { body });
    }

    delete<Answer>(path: string, body?: object): Promise<Answer> {
        return this.#request('DELETE', path, { body });
    }

    async #request<Answer>(method: string, path: string, { body, signal, timeoutMs = TIMEOUT_MS }: { body?: object | undefined; signal?: AbortSignal | undefined; timeoutMs?: number }): Promise<Answer> {
        const { baseUrl, getToken, onSessionEnd, fetch = globalThis.fetch } = this.#options;
        const token = getToken();
        const timeout = AbortSignal.timeout(timeoutMs);
        let response: Response;
        try {
            response = await fetch(`${baseUrl}${path}`, {
                method,
                headers: { ...body && { 'Content-Type': 'application/json' }, ...token && { Authorization: `Bearer ${token}` } },
                body: body ? JSON.stringify(body) : null,
                signal: signal ? AbortSignal.any([signal, timeout]) : timeout
            });
        } catch (error) {
            // The screen that asked is already closed.
            if (signal?.aborted) throw error;
            throw new ApiError(0, 'errors.no_answer');
        }
        const text = await response.text().catch(() => '');
        let answer: unknown;
        try {
            answer = text ? JSON.parse(text) : undefined;
        } catch {
            // A wrong address or a proxy answers a page. It is not the answer of ThorMail, even with 200.
            if (response.ok) throw new ApiError(response.status, 'errors.unexpected');
        }
        if (response.ok) return answer as Answer;

        const details = typeof answer === 'object' && answer !== null ? answer as Record<string, unknown> : {};
        // An old answer must not close a session that was opened after it.
        if (response.status === 401 && token && token === getToken()) onSessionEnd();
        throw new ApiError(response.status, typeof details.error === 'string' ? details.error : 'errors.unexpected', details);
    }
}
