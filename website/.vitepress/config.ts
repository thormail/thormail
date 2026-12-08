import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';

/**
 * The documentation website. Its pages are the documents of the repository, so there is only one copy of each:
 * the README is the home page, and a link that works on GitHub works here too.
 * BASE is the path where it is served, such as /thormail/ on GitHub Pages.
 */
const REPOSITORY = 'https://github.com/thormail/thormail';
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** A relative link to something that is not a page, such as a folder or LICENSE, which only GitHub can show. */
const isRepositoryFile = (href: string) => !/^[a-z]+:|^#|^\//i.test(href) && !/\.md(#|$)/.test(href) && !/\.(png|svg|jpe?g|gif|webp)$/.test(href);

const guide = (folder: string, pages: readonly (readonly [string, string])[]) =>
    pages.map(([text, page]) => ({ text, link: `/${folder}/${page}` }));

export default defineConfig({
    title: 'ThorMail',
    description: 'A self-hosted messaging API for any channel: email, SMS, WhatsApp, push, data or IoT. Free and open source.',
    lang: 'en-US',
    base: process.env.BASE ?? '/',
    srcDir: '..',
    srcExclude: ['**/node_modules/**', 'AGENTS.md', 'CLAUDE.md', '.github/**', 'docker/hub/**', 'website/**'],
    rewrites: { 'README.md': 'index.md', ':folder/README.md': ':folder/index.md', ':folder/:part/README.md': ':folder/:part/index.md' },
    cleanUrls: true,
    head: [['link', { rel: 'icon', href: `${process.env.BASE ?? '/'}favicon.ico` }]],
    // The README shows where the dashboard opens after the installation.
    ignoreDeadLinks: 'localhostLinks',
    // The pages are outside this folder, so Vue comes from its node_modules.
    vite: {
        resolve: { alias: { vue: fileURLToPath(new URL('../node_modules/vue', import.meta.url)) } },
        // The logo and the icon live in this folder, not next to the pages.
        publicDir: fileURLToPath(new URL('../public', import.meta.url))
    },
    markdown: {
        // The guides show template gaps such as `{{name}}` in inline code: Vue must not read them.
        config(md) {
            const render = md.renderer.rules.code_inline;
            if (!render) throw new Error('markdown-it has no renderer for inline code');
            md.renderer.rules.code_inline = (...args) => render(...args).replace('<code', '<code v-pre');
            const open = md.renderer.rules.link_open ?? ((tokens, index, options, _env, self) => self.renderToken(tokens, index, options));
            md.renderer.rules.link_open = (tokens, index, options, env: { path: string }, self) => {
                const token = tokens[index];
                const href = token?.attrGet('href');
                if (token && href && isRepositoryFile(href)) token.attrSet('href', `${REPOSITORY}/blob/main/${join(dirname(relative(ROOT, env.path)), href)}`);
                return open(tokens, index, options, env, self);
            };
        }
    },
    themeConfig: {
        logo: '/logo.png',
        nav: [
            { text: 'Start', link: '/' },
            { text: 'Guides', link: '/docs/guides/dashboard/connect-a-provider' },
            { text: 'API', link: '/docs/contracts/api/send' },
            { text: 'Changelog', link: '/CHANGELOG' },
            { text: 'Adapters', link: 'https://github.com/thormail/thormail-ecosystem' }
        ],
        sidebar: [
            { text: 'Start', items: [{ text: 'What it is', link: '/' }, { text: 'Run with Docker', link: '/docker/' }, { text: 'Update from the beta', link: '/docs/guides/update-an-installation-of-an-older-version' }] },
            {
                text: 'Use the dashboard',
                items: guide('docs/guides/dashboard', [
                    ['Connect a provider', 'connect-a-provider'], ['Create a template', 'create-a-template'], ['Write a routing rule', 'write-a-routing-rule'],
                    ['Add a person', 'add-a-person'], ['Turn on two-step verification', 'turn-on-two-step-verification'], ['Follow a message', 'follow-a-message']
                ])
            },
            { text: 'Send from your application', items: guide('docs/guides/api', [['Send messages', 'send-messages'], ['Write templates', 'write-templates']]) },
            {
                text: 'Providers',
                items: [
                    ...guide('docs/guides/adapters', [['Connect providers', 'connect-providers'], ['Write an adapter', 'write-an-adapter']]),
                    { text: 'Watch and solve problems', link: '/docs/guides/watch-and-solve-problems' }
                ]
            },
            { text: 'Reference', items: [{ text: 'Send API', link: '/docs/contracts/api/send' }, { text: 'Adapter interface', link: '/docs/contracts/adapters/adapter' }] },
            {
                text: 'Inside',
                collapsed: true,
                items: [
                    { text: 'Vision', link: '/docs/vision' }, { text: 'Architecture', link: '/docs/architecture' },
                    ...guide('docs/decisions', [
                        ['Decision 1: TypeScript everywhere', '0001-use-typescript-everywhere'], ['Decision 2: only PostgreSQL', '0002-use-only-postgresql'],
                        ['Decision 3: the dashboard in React', '0003-write-the-dashboard-again-in-react'], ['Decision 4: workers in Node.js', '0004-keep-the-workers-in-node-js'],
                        ['Decision 5: quantum-safe cryptography', '0005-use-cryptography-that-resists-quantum-computers'], ['Decision 6: owner and roles', '0006-one-owner-of-the-installation-and-roles-per-workspace'],
                        ['Decision 7: the status webhook', '0007-tell-the-status-of-a-message-to-an-address-of-its-request']
                    ])
                ]
            },
            { text: 'Project', items: [{ text: 'Changelog', link: '/CHANGELOG' }, { text: 'Contribute', link: '/CONTRIBUTING' }, { text: 'Security', link: '/SECURITY' }] }
        ],
        socialLinks: [{ icon: 'github', link: 'https://github.com/thormail/thormail' }],
        search: { provider: 'local' },
        editLink: { pattern: 'https://github.com/thormail/thormail/edit/main/:path', text: 'Change this page on GitHub' },
        footer: { message: 'Free and open source, under the MIT license.', copyright: 'Copyright © Jose Daniel Canchila (JODACAME)' }
    }
});
