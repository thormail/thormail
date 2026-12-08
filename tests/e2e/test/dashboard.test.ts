import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type Browser, chromium, type Page } from 'playwright-core';
import { OWNER } from './thormail.ts';

/** The dashboard as people use it: in a browser, with the mouse and the keyboard. */
const DASHBOARD = process.env.DASHBOARD_URL ?? 'http://app-dashboard:3000';
let browser: Browser;
let page: Page;

before(async () => {
    browser = await chromium.connect(process.env.BROWSER_URL ?? 'ws://browser:3000/');
    page = await (await browser.newContext({ locale: 'en-US' })).newPage();
    await page.goto(`${DASHBOARD}/queue`);
    await page.getByLabel('Email').fill(OWNER.email);
    await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('main').waitFor();
});
after(() => browser?.close());

test('the select of the dashboard is used with the keyboard, as the one of a browser', async () => {
    const range = page.getByRole('button', { name: /^Days/ });
    await range.waitFor();
    assert.equal(await range.innerText(), 'Today');
    await range.focus();
    await page.keyboard.press('ArrowDown');
    const list = page.getByRole('listbox');
    await list.waitFor();
    assert.equal(await page.locator(':focus').getAttribute('role'), 'listbox', 'the focus goes to the list');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await list.waitFor({ state: 'detached' });
    // The screen reads the new range from the address, so it shows it a moment later.
    await page.getByRole('button', { name: /^Days Last 7 days/ }).waitFor();
    assert.equal(await page.locator(':focus').getAttribute('aria-haspopup'), 'listbox', 'the focus comes back to the select');
});

test('inside a dialog, Escape closes only the list, and the chosen option goes in the form', async () => {
    await page.goto(`${DASHBOARD}/users`);
    await page.getByRole('button', { name: 'Add person' }).click();
    const dialog = page.getByRole('dialog');
    const role = dialog.getByRole('button', { name: /^Role/ });
    assert.match(await role.innerText(), /Member/, 'a new person starts with the role that gives the least');
    await role.focus();
    await page.keyboard.press('ArrowDown');
    await page.getByRole('listbox').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('listbox').waitFor({ state: 'detached' });
    assert.ok(await dialog.isVisible(), 'the dialog stays open');

    await role.click();
    await page.getByRole('option', { name: /Manager/ }).click();
    assert.match(await role.innerText(), /Manager/);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
});
