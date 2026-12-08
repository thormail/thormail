import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';

const compress = promisify(brotliCompress);

const TYPES: Record<string, string> = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.js': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.txt': 'text/plain; charset=utf-8',
    '.woff2': 'font/woff2'
};
const COMPRESSIBLE = new Set(['.css', '.html', '.js', '.svg', '.txt']);

export interface StaticFile {
    type: string;
    body: Buffer;
    compressed: Buffer | undefined;
}

export async function createFile(name: string, body: Buffer): Promise<StaticFile> {
    const extension = extname(name);
    return {
        type: TYPES[extension] ?? 'application/octet-stream',
        body,
        compressed: COMPRESSIBLE.has(extension) ? await compress(body) : undefined
    };
}

/** Reads the whole build once. It is small, and a request can never reach another file of the disk. */
export async function loadFiles(folder: string): Promise<Map<string, StaticFile>> {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    return new Map(await Promise.all(entries.filter(entry => entry.isFile()).map(async entry => {
        const path = join(entry.parentPath, entry.name);
        const address = `/${relative(folder, path).split(sep).join('/')}`;
        return [address, await createFile(path, await readFile(path))] as const;
    })));
}
