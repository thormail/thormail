import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { type Browser, type BrowserContext, chromium, type Locator, type Page } from 'playwright-core';
import { addPerson, codeOf, createWorkspace, firstMail, install, passwordCode, SMTP, SMTP_ADAPTER, type TestWorkspace, until } from './thormail.ts';

/** Complete flows in a browser. The tests only use what a person sees: the texts, the fields and the buttons. */
const DASHBOARD = process.env.DASHBOARD_URL ?? 'http://app-dashboard:3000';
/** Where a browser allows passkeys without HTTPS. Nothing listens there: the test brings the pages of the dashboard. */
const LOCAL = 'http://localhost:3000';
const PASSWORD = 'A-person-Passw0rd!';

let browser: Browser;
let smtp: string;
let office: TestWorkspace;
let contexts: { context: BrowserContext; problems: string[] }[] = [];

before(async () => {
    browser = await chromium.connect(process.env.BROWSER_URL ?? 'ws://browser:3000/');
    smtp = await install(SMTP_ADAPTER.name, SMTP_ADAPTER.version);
    office = await createWorkspace('Office');
    await office.connect(smtp, SMTP);
    await office.sendsTheEmailsOfThorMail();
});
after(() => browser?.close());
afterEach(async () => {
    const problems = contexts.flatMap(({ problems }) => problems);
    await Promise.all(contexts.map(({ context }) => context.close()));
    contexts = [];
    assert.deepEqual(problems, [], 'the code of the dashboard failed in the browser');
});

async function openBrowser({ locale = 'en-US' } = {}): Promise<Page> {
    const context = await browser.newContext({ locale });
    context.setDefaultTimeout(20_000);
    const problems: string[] = [];
    contexts.push({ context, problems });
    const page = await context.newPage();
    page.on('pageerror', error => problems.push(String(error)));
    return page;
}

const roleOf = async (workspace: TestWorkspace, preset: string) =>
    (await workspace.manage('GET', '/api/roles') as { id: string; preset: string | null }[]).find(role => role.preset === preset)!.id;

/** A browser where a person of the workspace is already signed in. */
async function openAs(workspace: TestWorkspace, email: string, { preset = 'admin', locale = 'en-US', address = DASHBOARD } = {}): Promise<Page> {
    const { token, user } = await addPerson(workspace, email, await roleOf(workspace, preset), PASSWORD);
    const page = await openBrowser({ locale });
    await page.addInitScript(([savedToken, savedUser]) => {
        // Not in the preview of a message, which has no storage, and only the first time, so that signing out works.
        if (window !== window.top || sessionStorage.getItem('is-ready')) return;
        sessionStorage.setItem('is-ready', 'true');
        localStorage.setItem('thormail_token', savedToken!);
        localStorage.setItem('thormail_user', savedUser!);
    }, [token, JSON.stringify(user)]);
    if (address === LOCAL) {
        // The browser asks before a page of localhost calls another computer of the network.
        await page.context().grantPermissions(['local-network-access'], { origin: LOCAL });
        await page.route(`${LOCAL}/**`, async route => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(LOCAL, DASHBOARD) }) }));
    }
    await page.goto(address);
    await menu(page).waitFor();
    return page;
}

const menu = (page: Page) => page.getByRole('navigation').first();
const button = (place: Page | Locator, name: string | RegExp) => place.getByRole('button', { name, exact: typeof name === 'string' });
const dialogOf = (page: Page) => page.getByRole('dialog').last();

/** Presses the button of a form of the account. All the tests share its limit for each minute, so it waits as long as the server says. */
async function pressInTurn(page: Page, name: string, path: string): Promise<void> {
    for (;;) {
        const [response] = await Promise.all([page.waitForResponse(answer => answer.url().endsWith(path) && answer.request().method() === 'POST'), button(page, name).click()]);
        if (response.status() !== 429) return;
        await page.waitForTimeout(Number((await response.json()).retryAfter ?? 60) * 1000);
    }
}

async function signInWithForm(page: Page, email: string): Promise<void> {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await pressInTurn(page, 'Sign in', '/api/auth/login');
}

async function fillSmtp(dialog: Locator, { name, from }: { name: string; from: string }): Promise<void> {
    await dialog.getByLabel('SMTP Host').fill(SMTP.host);
    await dialog.getByLabel('SMTP Port').fill(SMTP.port);
    await dialog.getByLabel('Username').fill(SMTP.auth_user);
    await dialog.getByLabel('Password', { exact: true }).fill(SMTP.auth_pass);
    const next = button(dialog, 'Next');
    if (await next.count()) await next.click();
    else await button(dialog, /Messages/).click();
    await dialog.getByLabel('From Email').fill(from);
    await dialog.getByLabel('Adapter Name').fill(name);
}

/** The row of a message in the queue. */
const rowOf = (page: Page, subject: string) => page.getByRole('row').filter({ hasText: subject });

test('an invited person creates a password, connects a provider and sees the first message arrive', async () => {
    const workspace = await createWorkspace('Start');
    const email = 'start@example.com';
    await workspace.manage('POST', '/api/members', { email, roleId: await roleOf(workspace, 'admin') });

    const page = await openBrowser();
    await page.goto(DASHBOARD);
    await page.getByRole('link', { name: 'Recover your password' }).click();
    await page.getByRole('heading', { name: 'Recover your password' }).waitFor();
    await page.getByLabel('Email').fill(email);
    await pressInTurn(page, 'Send the code', '/api/auth/forgot-password');
    await page.getByLabel('Code').fill(await passwordCode(email));
    await page.getByLabel('New password').fill(PASSWORD);
    await pressInTurn(page, 'Save the password', '/api/auth/reset-password');
    await page.getByText('The password is saved. Sign in with it.').waitFor();
    await signInWithForm(page, email);
    await menu(page).waitFor();

    await page.goto(`${DASHBOARD}/adapters`);
    await button(page, 'Connect').click();
    await button(dialogOf(page), /^SMTP/).first().click();
    await fillSmtp(dialogOf(page), { name: 'Main mailbox', from: 'start-shop@example.com' });
    await button(dialogOf(page), 'Next').click();
    await button(dialogOf(page), 'Try and connect').click();
    await page.getByRole('heading', { name: 'Main mailbox' }).waitFor();

    await page.goto(`${DASHBOARD}/queue`);
    await page.getByText('There are no messages here.').first().waitFor();
    await workspace.send({ to: 'client@example.com', subject: 'The first one', body: '<p>Hello, client</p>' });
    // Nobody reloads the page: the server tells that there is something new.
    await rowOf(page, 'The first one').filter({ hasText: 'Sent' }).filter({ hasText: 'Main mailbox' }).waitFor();
    await button(page, 'The first one').click();
    await button(dialogOf(page), 'See the content').click();
    await page.frameLocator('iframe[title="Preview"]').getByText('Hello, client').waitFor();
    assert.equal((await firstMail('client@example.com')).From.Address, 'start-shop@example.com');
});

test('a person finds a message that failed, corrects the provider and sends it again', async () => {
    const workspace = await createWorkspace('Repair in the dashboard');
    await workspace.connect(smtp, { ...SMTP, custom_name: 'Broken mailbox', fromEmail: 'not an address' });
    const { json } = await workspace.send({ to: 'again@example.com', subject: 'Invoice 31' });
    await workspace.result(json.id);

    const page = await openAs(workspace, 'repair-person@example.com');
    await page.goto(`${DASHBOARD}/queue`);
    await page.getByRole('searchbox', { name: 'Address, subject or ID' }).fill('again@example.com');
    await page.keyboard.press('Enter');
    await rowOf(page, 'Invoice 31').filter({ hasText: 'Failed' }).waitFor();

    await page.goto(`${DASHBOARD}/adapters`);
    await button(page, 'Configure').click();
    await button(dialogOf(page), 'Write another connection').click();
    await fillSmtp(dialogOf(page), { name: 'Good mailbox', from: 'repaired@example.com' });
    await button(dialogOf(page), 'Save').click();
    await page.getByRole('heading', { name: 'Good mailbox' }).waitFor();

    await page.goto(`${DASHBOARD}/queue`);
    await button(page, 'Invoice 31').click();
    await button(dialogOf(page), 'Send again').click();
    await button(dialogOf(page), 'Send again').click();
    await rowOf(page, 'Invoice 31').filter({ hasText: 'Sent' }).waitFor();
    assert.equal((await firstMail('again@example.com')).From.Address, 'repaired@example.com');
});

test('a person writes a rule, tries it, and turns it off', async () => {
    const workspace = await createWorkspace('Rules in the dashboard');
    await workspace.connect(smtp, { ...SMTP, custom_name: 'General', fromEmail: 'general-ui@example.com' }, { priority: 10 });
    await workspace.connect(`${smtp}_2`, { ...SMTP, custom_name: 'For companies', fromEmail: 'companies-ui@example.com' });
    const page = await openAs(workspace, 'rules-person@example.com');
    await page.goto(`${DASHBOARD}/adapters/rules`);
    await button(page, 'New rule').click();
    const dialog = dialogOf(page);
    assert.ok(await button(dialog, 'Save').isDisabled(), 'a rule without adapters cannot be saved');
    await dialog.getByLabel('What comes after the @').fill('company.example');
    await dialog.getByRole('checkbox', { name: /For companies/ }).check();
    await dialog.getByText('Try it or give it a name').click();
    await dialog.getByLabel('Write an address, to see if it uses this rule').fill('a@other.example');
    await button(dialog, 'Try it').click();
    await dialog.getByText('It does not fit.').waitFor();
    await dialog.getByLabel('Write an address, to see if it uses this rule').fill('a@company.example');
    await button(dialog, 'Try it').click();
    await dialog.getByText('It fits.').waitFor();
    await button(dialog, 'Save').click();

    let number = 0;
    const isSentBy = (address: string) => until(`the messages from ${address}`, async () => {
        const to = `ui${++number}@company.example`;
        await workspace.send({ to, subject: 'Rule' });
        return (await firstMail(to)).From.Address === address;
    });
    const isOn = page.getByRole('switch', { name: 'Use the rule company.example' });
    assert.ok(await isOn.isChecked());
    await isSentBy('companies-ui@example.com');
    await isOn.click();
    await isSentBy('general-ui@example.com');
});

test('a person writes a template, and an application sends with it', async () => {
    const workspace = await createWorkspace('Templates in the dashboard');
    await workspace.connect(smtp, SMTP);
    const page = await openAs(workspace, 'templates-person@example.com');
    await page.goto(`${DASHBOARD}/templates`);
    await page.getByRole('link', { name: 'New template' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Order ready');
    await page.getByLabel(/^Subject/).fill('Order {{order.id}} is ready');
    await button(page, 'Save').click();
    await button(page, 'Saved').waitFor();
    await button(page, 'Details').click();
    const templateId = Number(await page.getByLabel('ID for your application').inputValue());
    assert.ok(templateId > 0);
    await workspace.send({ to: 'template-ui@example.com', templateId, data: { order: { id: 77 } } });
    assert.equal((await firstMail('template-ui@example.com')).Subject, 'Order 77 is ready');
});

test('a person turns on the second step, signs out and enters with the code of the phone', async () => {
    const email = 'two-steps@example.com';
    const page = await openAs(office, email);
    await page.goto(`${DASHBOARD}/profile`);
    await button(page, 'Turn on').click();
    await dialogOf(page).getByLabel('Current password').fill(PASSWORD);
    await button(dialogOf(page), 'Continue').click();
    const secret = (await dialogOf(page).locator('code').innerText()).replaceAll(' ', '');
    const now = Date.now();
    await dialogOf(page).getByLabel('6-digit code').fill(codeOf(secret, now));
    await button(dialogOf(page), 'Turn on').click();
    await button(dialogOf(page), 'I saved them').click();

    await button(page, 'Sign out').click();
    await signInWithForm(page, email);
    await page.getByText('Write the code of your authenticator app.').waitFor();
    // A code works once, so this is the next one of the app.
    await page.getByLabel('Code').fill(codeOf(secret, now + 30_000));
    await page.keyboard.press('Enter');
    await button(page, 'Sign out').waitFor();
});

test('a person adds a passkey, enters with it without a password, and deletes it', async () => {
    const page = await openAs(office, 'passkey@example.com', { address: LOCAL });
    const device = await page.context().newCDPSession(page);
    await device.send('WebAuthn.enable');
    await device.send('WebAuthn.addVirtualAuthenticator', {
        options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
    });
    await page.goto(`${LOCAL}/profile`);
    await button(page, 'Add a passkey').click();
    await dialogOf(page).getByLabel('Name').fill('Laptop of the tests');
    await dialogOf(page).getByLabel('Current password').fill(PASSWORD);
    await button(dialogOf(page), 'Add a passkey').click();
    await page.getByText('Laptop of the tests').waitFor();

    await button(page, 'Sign out').click();
    await button(page, 'Sign in with a passkey').click();
    await button(page, 'Sign out').waitFor();

    await page.goto(`${LOCAL}/profile`);
    await page.getByText(/^Last used on/).waitFor();
    await button(page, 'Delete the passkey Laptop of the tests').click();
    await dialogOf(page).getByLabel('Current password').fill(PASSWORD);
    await button(dialogOf(page), 'Delete passkey').click();
    await button(page, 'Delete the passkey Laptop of the tests').waitFor({ state: 'detached' });
});

test('a person only sees what the role allows, in the language of the browser', async () => {
    const page = await openAs(office, 'member-es@example.com', { preset: 'member', locale: 'es-ES' });
    await button(page, 'Salir').waitFor();
    const links = await menu(page).getByRole('link').evaluateAll(items => items.map(item => item.getAttribute('href')));
    assert.ok(links.includes('/queue'), JSON.stringify(links));
    for (const hidden of ['/users', '/settings', '/adapters', '/templates']) assert.ok(!links.includes(hidden), `${hidden} is in ${JSON.stringify(links)}`);
});
