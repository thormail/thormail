import { chromium, type Locator, type Page } from 'playwright-core';
import { SMTP_ADAPTER } from '../test/thormail.ts';
import { capture, type Mark } from './marks.ts';

/**
 * Makes the pictures of the guides of the dashboard in docs/images/guides: it uses the real dashboard in a browser and
 * draws numbered marks over the real buttons and fields. Run it again when a screen changes: `./run.sh`.
 * Usage: node guides.ts [name of one guide]
 */

const DASHBOARD = required('DASHBOARD_URL');
const API = required('THORMAIL_URL');
const OWNER = { email: required('EMAIL'), password: required('PASSWORD') };
const SMTP_HOST = process.env.SMTP_HOST ?? 'mailpit';
const OUTPUT = process.env.OUTPUT ?? '/output';

function required(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is missing`);
    return value;
}

async function request<Answer>(token: string | undefined, method: string, path: string, body?: unknown): Promise<Answer> {
    const response = await fetch(API + path, {
        method,
        headers: { 'content-type': 'application/json', ...token && { authorization: `Bearer ${token}` } },
        signal: AbortSignal.timeout(120_000),
        ...body !== undefined && { body: JSON.stringify(body) }
    });
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`);
    return await response.json() as Answer;
}

/** What the pictures show: a provider, templates and messages. It only adds what is missing, so it can run again. */
async function prepare(): Promise<void> {
    const { token, user } = await request<{ token: string; user: { workspaceId: string } }>(undefined, 'POST', '/api/auth/login', OWNER);
    const call = <Answer>(method: string, path: string, body?: unknown) => request<Answer>(token, method, path, body);

    const smtpKey = async () => (await call<{ modules: { packageName: string; adapterKey: string }[] }>('GET', '/api/modules/installed'))
        .modules.find(({ packageName }) => packageName === SMTP_ADAPTER.name)?.adapterKey;
    let smtp = await smtpKey();
    if (!smtp) {
        const { analysis } = await call<{ analysis: { tempPath: string } }>('POST', '/api/modules/analyze', { packageName: SMTP_ADAPTER.name, version: SMTP_ADAPTER.version });
        await call('POST', '/api/modules/install-final', { packageName: SMTP_ADAPTER.name, tempPath: analysis.tempPath });
        smtp = await smtpKey();
        if (!smtp) throw new Error('The SMTP adapter is not installed after its installation');
    }
    // The list has every installed adapter, connected or not.
    const adapters = await call<{ isConfigured: boolean }[]>('GET', '/api/workspace/config');
    if (!adapters.some(({ isConfigured }) => isConfigured)) {
        await call('POST', '/api/workspace/config', {
            identifier: smtp, priority: 1,
            credentials: { custom_name: 'Shop mailbox', host: SMTP_HOST, port: '1025', secure: 'false', auth_user: 'shop', auth_pass: 'shop', fromEmail: 'shop@example.com', fromName: 'Northwind' }
        });
    }
    const templates = await call<{ name: string }[]>('GET', '/api/templates');
    const card = (title: string, text: string) => `<div style="font-family:Arial,sans-serif;max-width:520px;margin:24px auto;padding:32px;border-radius:12px;background:#fff;color:#18181b"><h1 style="font-size:22px">${title}</h1><p style="line-height:1.5;color:#52525b">${text}</p></div>`;
    for (const template of [
        { name: 'Welcome', subject: 'Welcome to Northwind, {{name}}', folder: 'Account', content_html: card('Welcome, {{name}}', 'Your account is ready.') },
        { name: 'Order shipped', subject: 'Order {{order.id}} is on its way', folder: 'Orders', content_html: card('Your order is on its way', 'Order {{order.id}} left our warehouse today.') }
    ].filter(({ name }) => !templates.some(saved => saved.name === name))) await call('POST', '/api/templates', template);

    const { api_key: apiKey } = await call<{ api_key: string }>('GET', `/api/workspace/${user.workspaceId}`);
    const { jobs } = await call<{ jobs: unknown[] }>('GET', '/api/queue/jobs');
    if (jobs.length >= 3) return;
    for (const [to, subject] of [['olivia@example.com', 'Your invoice 1024'], ['liam@example.com', 'Order 40012 is on its way'], ['emma@example.com', 'Welcome to Northwind, Emma']]) {
        const response = await fetch(`${API}/v1/send`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-workspace-id': user.workspaceId, 'x-api-key': apiKey },
            body: JSON.stringify({ to, subject, body: `<p>${subject}</p>` })
        });
        if (response.status !== 202) throw new Error(`The message for ${to} answered ${response.status}`);
    }
}

const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('button', { name, exact: typeof name === 'string' }).first();
const dialogOf = (page: Page) => page.locator('dialog[open]');

/** Each guide: its pictures, in the order of its steps. */
const GUIDES: Record<string, (page: Page, shot: (name: string, marks: Mark[]) => Promise<void>) => Promise<void>> = {
    async 'connect-a-provider'(page, shot) {
        await page.goto(`${DASHBOARD}/adapters`);
        const connect = button(page, 'Connect');
        await shot('open', [{ target: connect, step: 1, note: 'Connect a new provider', side: 'left' }]);
        await connect.click();
        const dialog = dialogOf(page);
        const smtp = button(dialog, /^SMTP/);
        await shot('choose', [{ target: smtp, step: 2, note: 'Choose the adapter of your provider', side: 'left' }]);
        await smtp.click();
        await dialog.getByLabel('SMTP Host').fill('smtp.example.com');
        await dialog.getByLabel('Username').fill('shop@example.com');
        await dialog.getByLabel('Password', { exact: true }).fill('a-password');
        await shot('account', [
            { target: dialog.getByLabel('SMTP Host'), step: 3, note: 'The data that your provider gives you', side: 'left' },
            { target: button(dialog, 'Next'), step: 4, side: 'left' }
        ]);
        await button(dialog, 'Next').click();
        await dialog.getByRole('button', { name: /Messages/ }).and(dialog.locator('[aria-current=step]')).waitFor();
        const fields = dialog.locator('input:visible');
        await shot('messages', [
            { target: fields.first(), step: 5, note: 'Who the messages come from', side: 'left' },
            { target: button(dialog, 'Next'), step: 6, side: 'left' }
        ]);
    },

    async 'create-a-template'(page, shot) {
        await page.goto(`${DASHBOARD}/templates`);
        const create = page.getByRole('link', { name: 'New template' });
        await shot('open', [{ target: create, step: 1, note: 'Start a new template', side: 'below' }]);
        await create.click();
        await page.getByLabel('Name', { exact: true }).fill('Order shipped');
        await page.getByLabel(/^Subject/).fill('Order {{order.id}} is on its way');
        await shot('details', [
            { target: page.getByLabel('Name', { exact: true }), step: 2, note: 'A name to find it', side: 'right' },
            { target: page.getByLabel(/^Subject/), step: 3, note: 'Gaps such as {{order.id}} are filled when it is sent', side: 'left' },
            { target: page.getByRole('group', { name: 'Where it is used' }), step: 4, note: 'One workspace, or all of them', side: 'right' }
        ]);
        const code = button(page, 'Code');
        await code.click();
        await shot('code', [
            { target: code, step: 5, note: 'Write the message', side: 'below' },
            { target: button(page, 'Save'), step: 6, side: 'left' }
        ]);
    },

    async 'write-a-routing-rule'(page, shot) {
        await page.goto(`${DASHBOARD}/adapters/rules`);
        const create = button(page, 'New rule');
        await shot('open', [{ target: create, step: 1, note: 'Add a rule', side: 'left' }]);
        await create.click();
        const dialog = dialogOf(page);
        await dialog.getByLabel('What comes after the @').fill('gmail.com');
        await dialog.getByRole('checkbox').first().check();
        await shot('form', [
            { target: dialog.getByRole('group', { name: 'Messages it applies to' }), step: 2, note: 'Which messages', side: 'left' },
            { target: dialog.getByLabel('What comes after the @'), step: 3, side: 'left' },
            { target: dialog.getByRole('checkbox').first(), step: 4, note: 'Who sends them', side: 'left' }
        ]);
    },

    async 'add-a-person'(page, shot) {
        await page.goto(`${DASHBOARD}/users`);
        const add = button(page, 'Add person');
        await shot('open', [{ target: add, step: 1, note: 'Add someone to this workspace', side: 'left' }]);
        await add.click();
        const dialog = dialogOf(page);
        await dialog.getByLabel('Email').fill('ana@example.com');
        await shot('form', [
            { target: dialog.getByLabel('Email'), step: 2, note: 'They get an email to enter', side: 'right' },
            { target: button(dialog, /^Role/), step: 3, note: 'What they can do', side: 'right' },
            { target: dialog.getByRole('list'), step: 4, note: 'Each screen, as the role allows it', side: 'right' }
        ]);
    },

    async 'turn-on-two-step-verification'(page, shot) {
        await page.goto(`${DASHBOARD}/profile`);
        const turnOn = button(page, 'Turn on');
        await shot('open', [{ target: turnOn, step: 1, note: 'In your profile, under Security', side: 'left' }]);
        await turnOn.click();
        const dialog = dialogOf(page);
        await dialog.getByLabel('Current password').fill(OWNER.password);
        await button(dialog, 'Continue').click();
        const code = dialog.getByRole('img').first();
        await code.waitFor();
        await shot('code', [
            { target: code, step: 2, note: 'Scan it with an authenticator app', side: 'left' },
            { target: dialog.getByRole('textbox').last(), step: 3, note: 'Write the code that the app shows', side: 'right' }
        ]);
        await page.keyboard.press('Escape');
    },

    async 'follow-a-message'(page, shot) {
        await page.goto(`${DASHBOARD}/queue`);
        const search = page.getByRole('searchbox', { name: 'Address, subject or ID' });
        const status = page.getByRole('group', { name: 'Status' });
        const first = page.getByRole('table').getByRole('button').first();
        await first.waitFor();
        await shot('queue', [
            { target: status, step: 1, note: 'How many messages are in each status', side: 'below' },
            { target: search, step: 2 },
            { target: first, step: 3, side: 'right' }
        ]);
        await first.click();
        const dialog = dialogOf(page);
        await dialog.waitFor();
        await shot('message', [{ target: dialog.getByRole('list').first(), step: 4, note: 'Everything that happened to it, step by step', side: 'left' }]);
    }
};

await prepare();
const browser = await chromium.connect(process.env.BROWSER_URL ?? 'ws://browser:3000/');
try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: 'en-US', colorScheme: 'light', viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(DASHBOARD);
    await page.getByLabel('Email').fill(OWNER.email);
    await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
    await button(page, 'Sign in').click();
    // The sign-in page has a main part too: the menu only appears after the sign-in.
    await page.getByRole('navigation', { name: 'Main menu' }).waitFor();
    const only = process.argv[2];
    for (const [guide, run] of Object.entries(GUIDES).filter(([name]) => !only || name === only)) {
        await run(page, async (name, marks) => {
            // Let the screen finish its animations and its data, so the picture is what a person sees.
            await page.waitForLoadState('networkidle');
            await page.waitForTimeout(400);
            await capture(page, `${OUTPUT}/${guide}-${name}.png`, marks);
        }).catch(async (error: unknown) => {
            // The screen at the moment of the failure says which step changed.
            await page.screenshot({ path: `${OUTPUT}/failed-${guide}.png` });
            throw error;
        });
        if (await dialogOf(page).count()) await page.keyboard.press('Escape');
        console.log(`${guide}: done`);
    }
} finally {
    await browser.close();
}
