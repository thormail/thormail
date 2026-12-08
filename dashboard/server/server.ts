import { createServer, type Server } from 'node:http';
import { createFile, loadFiles } from './files.ts';
import { configurePage } from './page.ts';

const HEADERS = { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

/**
 * Serves the build of the dashboard, for the Docker image. Any other static hosting also works.
 * @param apiBase Address of the backend for the browser. Empty when both have the same address.
 */
export async function createDashboardServer({ folder, apiBase }: { folder: string; apiBase: string }): Promise<Server> {
    const files = await loadFiles(folder);
    const index = files.get('/index.html');
    if (!index) throw new Error(`There is no build in ${folder}`);
    const page = await createFile('index.html', Buffer.from(configurePage(index.body.toString(), apiBase)));
    files.delete('/index.html');

    return createServer((request, response) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            response.writeHead(405, { Allow: 'GET, HEAD' }).end();
            return;
        }
        const path = request.url?.split('?', 1)[0] ?? '/';
        const isAsset = path.startsWith('/assets/');
        // Any other address is a screen, and the page decides which one.
        const file = files.get(path) ?? (isAsset ? undefined : page);
        if (!file) {
            response.writeHead(404, HEADERS).end();
            return;
        }
        const compressed = /\bbr\b/.test(String(request.headers['accept-encoding'])) ? file.compressed : undefined;
        const body = compressed ?? file.body;
        response.writeHead(200, {
            ...HEADERS,
            'Content-Type': file.type,
            'Content-Length': body.length,
            // The names of the assets change with their content.
            'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
            Vary: 'Accept-Encoding',
            ...compressed && { 'Content-Encoding': 'br' }
        });
        response.end(request.method === 'HEAD' ? undefined : body);
    });
}
