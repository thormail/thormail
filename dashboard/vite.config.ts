import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { configurePage, readApiBase } from './server/page.ts';

/** In development the browser only talks to Vite, which passes these addresses to the backend. */
const target = process.env.API_TARGET ?? 'http://localhost:4000';

const configuration: Plugin = {
    name: 'configuration',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: html => configurePage(html, readApiBase(process.env)) }
};

export default defineConfig({
    plugins: [react(), configuration],
    server: {
        port: 3000,
        proxy: { '/api': target, '/health': target, '/v1': target, '/socket.io': { target, ws: true } }
    }
});
