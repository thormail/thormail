import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import { text } from 'node:stream/consumers';

export interface ReceivedRequest {
    host: string;
    method: string;
    path: string;
    headers: Record<string, string | string[] | undefined>;
    // Any, because each provider has its own format.
    body: any;
}

interface ProviderAnswer {
    status?: number;
    headers?: Record<string, string>;
    body: unknown;
}

const CERTIFICATES = process.env.CERTIFICATES ?? '/certificates';

/** Takes the place of the providers. The network of the tests sends their names here. */
export class Providers {
    readonly requests: ReceivedRequest[] = [];
    /** What a provider says. A test changes it to see a failure. */
    readonly answers = new Map<string, (request: ReceivedRequest) => ProviderAnswer>();
    readonly #server: Server;

    constructor() {
        const read = (file: string) => readFileSync(`${CERTIFICATES}/${file}`);
        this.#server = createServer({ key: read('key.pem'), cert: read('cert.pem') }, async (incoming, response) => {
            const content = await text(incoming);
            const request: ReceivedRequest = {
                host: incoming.headers.host ?? '', method: incoming.method ?? '', path: incoming.url ?? '', headers: incoming.headers,
                body: content.startsWith('{') ? JSON.parse(content) : content
            };
            this.requests.push(request);
            const { status = 200, headers, body } = this.answers.get(request.host)?.(request) ?? { status: 404, body: {} };
            response.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body));
        });
    }

    start(): Promise<void> {
        return new Promise(resolve => { this.#server.listen(443, resolve); });
    }

    stop(): void {
        this.#server.close();
        this.#server.closeAllConnections();
    }
}
