import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import * as store from '../../src/platform/store.ts';
import { startPopup } from '../../src/popup/popup.ts';
import { extension } from '../support/setup-unit.ts';

const html = readFileSync('src/popup/popup.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script'));

const get = <T extends HTMLElement>(selector: string) => document.querySelector(selector) as T;
const idle = () => new Promise((done) => setTimeout(done, 10));
const rows = () => [...document.querySelectorAll('#rules li .key')].map((key) => key.textContent);

async function open() {
  document.body.innerHTML = body;
  await startPopup();
}

async function add(text: string) {
  get<HTMLTextAreaElement>('#targets').value = text;
  get('#add').dispatchEvent(new Event('submit', { cancelable: true }));
  await idle();
}

describe('before any account is known', () => {
  it('explains what to do and disables adding', async () => {
    await open();
    expect(get('#no-accounts').hidden).toBe(false);
    expect(get<HTMLButtonElement>('#add button').disabled).toBe(true);
    expect(get('#empty').hidden).toBe(false);
  });
});

describe('with accounts', () => {
  beforeEach(async () => {
    await store.setAccounts('me', [{ login: 'work', sessionId: 2 }]);
  });

  it('adds several entries at once and keeps the ones it cannot read', async () => {
    await open();
    get<HTMLSelectElement>('#account').value = 'work';
    await add('Zeta, https://github.com/foo/bar/issues\nnot/a/repo');
    expect(rows()).toEqual(['foo/baradded by you', 'zetaadded by you']);
    expect((await store.loadSettings()).rules['zeta']).toEqual({ login: 'work', source: 'manual' });
    expect(get<HTMLTextAreaElement>('#targets').value).toBe('not/a/repo');
    expect(get('#message').className).toBe('error');
  });

  it.each([
    ['', 'Enter an organization'],
    ['one', 'Added.'],
    ['one two', 'Added 2.'],
  ])('answers %j with %j', async (text, message) => {
    await open();
    await add(text);
    expect(get('#message').textContent).toContain(message);
  });

  it('changes and removes a rule', async () => {
    await store.setRule('acme', 'signed-out', 'learned');
    await open();
    expect(rows()).toEqual(['acmefound automatically']);
    const select = get<HTMLSelectElement>('#rules select');
    expect(select.value).toBe('signed-out');
    select.value = 'work';
    select.dispatchEvent(new Event('change'));
    await idle();
    expect((await store.loadSettings()).rules['acme']).toEqual({ login: 'work', source: 'manual' });
    get('[aria-label="Remove acme"]').click();
    await idle();
    expect(rows()).toEqual([]);
  });

  it('turns the extension off', async () => {
    await open();
    const enabled = get<HTMLInputElement>('#enabled');
    enabled.checked = false;
    enabled.dispatchEvent(new Event('change'));
    await idle();
    expect((await store.loadSettings()).enabled).toBe(false);
  });

  it.each([
    ['https://github.com/acme/api', 'acme'],
    ['https://example.com/', ''],
    [undefined, ''],
  ])('on a tab showing %s suggests %j', async (url, suggestion) => {
    extension.tabs.query.mockResolvedValueOnce([url ? { url } : {}]);
    await open();
    expect(get<HTMLTextAreaElement>('#targets').value).toBe(suggestion);
  });
});

it('fails loudly if its page is missing something', async () => {
  document.body.innerHTML = '';
  await expect(startPopup()).rejects.toThrow('Missing #enabled');
});
