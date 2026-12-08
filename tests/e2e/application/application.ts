import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';

/**
 * The application of a user, which receives the status webhook. ThorMail only calls public addresses with a valid
 * certificate, and the tests do not turn that off. This container shares the network of the worker, where it adds a public
 * address that goes nowhere else, and the worker trusts the certificate that was made for this run.
 */
const ADDRESS = process.env.PUBLIC_ADDRESS ?? '';
const CONTROL_PORT = 8080;

interface Call {
    path: string;
    signature: string | undefined;
    body: string;
    answer: number;
}
const calls: Call[] = [];

/** `/down-once/...` fails the first time, and `/moved/...` always answers with another address. The rest receives. */
function chooseAnswer(path: string): number {
    if (path.startsWith('/moved/')) return 307;
    return path.startsWith('/down-once/') && !calls.some(call => call.path === path) ? 500 : 204;
}

execFileSync('ip', ['address', 'add', `${ADDRESS}/32`, 'dev', 'lo']);
createSecureServer({ key: readFileSync('/certificate/key.pem'), cert: readFileSync('/certificate/certificate.pem') }, async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const path = request.url ?? '';
    const answer = chooseAnswer(path);
    const signature = request.headers['x-thormail-signature'];
    calls.push({ path, signature: Array.isArray(signature) ? signature[0] : signature, body: Buffer.concat(chunks).toString(), answer });
    response.writeHead(answer, answer === 307 ? { location: `https://${ADDRESS}/followed` } : {}).end();
}).listen(443, ADDRESS);

/** What the tests ask. */
createServer((_request, response) => {
    response.setHeader('content-type', 'application/json').end(JSON.stringify(calls));
}).listen(CONTROL_PORT);
