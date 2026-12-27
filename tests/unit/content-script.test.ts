import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startContentScript } from '../../src/content/content-script.ts';
import { setState } from '../../src/content/tab-state.ts';
import { newAttempt } from '../../src/core/attempts.ts';
import { navigation } from '../../src/platform/navigation.ts';
import * as store from '../../src/platform/store.ts';
import { showPage, stubGitHub } from '../support/github-page.ts';
import { extension } from '../support/setup-unit.ts';

const url = 'https://github.com/acme/api';
const toast = () => document.getElementById('gas-toast')?.textContent ?? null;
const isCovered = () => document.getElementById('gas-cover') !== null;
/** What the background holds for this tab. */
const remembered = (name: string) => extension.tabState()[name] ?? null;
const lastReport = () =>
  extension.runtime.sendMessage.mock.calls
    .map(([message]) => message as { type: string })
    .findLast(({ type }) => type === 'report');

let page: AbortController;
beforeEach(() => {
  page = new AbortController();
  extension.runtime.sendMessage.mockReset(); // back to the fake background
  vi.spyOn(navigation, 'reload').mockReturnValue();
  vi.spyOn(navigation, 'assign').mockReturnValue();
  vi.spyOn(navigation, 'replace').mockReturnValue();
});
afterEach(() => {
  page.abort();
  document.getElementById('gas-toast')?.remove();
  document.getElementById('gas-cover')?.remove();
  vi.useRealTimers();
});

/** Loads the current page and waits until the script has nothing left to do. */
async function load() {
  startContentScript({ signal: page.signal });
  await idle();
}
const idle = () => new Promise((done) => setTimeout(done, 20));

describe('on a 404', () => {
  it('switches to another account and reloads, keeping the page hidden', async () => {
    showPage({ notFound: true });
    const github = stubGitHub();
    await load();
    expect(github.switchedTo()).toEqual([2]);
    expect(navigation.reload).toHaveBeenCalledOnce();
    expect(isCovered()).toBe(true);
    expect(toast()).toBe('Switching to @work…');
    expect(lastReport()).toMatchObject({ login: 'work', allow: true });
    expect(remembered('attempt')).toMatchObject({ start: 'me', tried: ['me'], switches: 1 });
  });

  it('uses a remembered session id without asking for the list', async () => {
    await store.setAccounts('me', [{ login: 'work', sessionId: 2 }]);
    showPage({ notFound: true });
    const github = stubGitHub();
    await load();
    expect(github.switchedTo()).toEqual([2]);
    expect(github.lists()).toBe(0);
  });

  it('asks for a fresh list when the remembered id is refused', async () => {
    await store.setAccounts('me', [{ login: 'work', sessionId: 9 }]);
    showPage({ notFound: true });
    const github = stubGitHub();
    await load();
    expect(github.switchedTo()).toEqual([9, 2]);
    expect(navigation.reload).toHaveBeenCalledOnce();
  });

  it('moves on to the next account when one is refused', async () => {
    showPage({ notFound: true });
    const github = stubGitHub({ others: { broken: 8, work: 2 } });
    await load();
    expect(github.switchedTo()).toEqual([8, 2]);
  });

  it.each([
    ['only one account is signed in', {}, 'Only one GitHub account'],
    ['the other session has expired', { work: null }, "Couldn't check @work"],
    ['the other account is refused', { work: 7 }, "Couldn't check @work"],
  ])('explains why nothing happened when %s', async (_, others, message) => {
    showPage({ notFound: true });
    stubGitHub({ others });
    await load();
    expect(toast()).toContain(message);
    expect(navigation.reload).not.toHaveBeenCalled();
    expect(isCovered()).toBe(false);
  });

  it('shows the 404 after every account has been tried', async () => {
    showPage({ notFound: true });
    await setState('attempt', { ...newAttempt(url, 'me', Date.now()), tried: ['me', 'work'] });
    stubGitHub();
    await load();
    expect(toast()).toContain('None of your GitHub accounts');
    expect(isCovered()).toBe(false);
  });

  it('stops after coming back to the first account, and stays quiet on a refresh', async () => {
    showPage({ notFound: true });
    await setState('attempt', {
      ...newAttempt(url, 'me', Date.now()),
      tried: ['me', 'work'],
      returning: true,
    });
    const github = stubGitHub();
    await load();
    expect(toast()).toContain('None of your GitHub accounts');
    expect(lastReport()).toMatchObject({ allow: true });
    await load();
    expect(github.switchedTo()).toEqual([]);
  });

  it('finishes even though github.com forgets everything when the account changes', async () => {
    const github = stubGitHub({
      others: { work: 2, me: 1 },
      switches: { 1: { success: true }, 2: { success: true } },
    });
    for (const login of ['me', 'work', 'me', 'me']) {
      sessionStorage.clear(); // what github.com does
      showPage({ login, notFound: true });
      await load();
    }
    expect(github.switchedTo()).toEqual([2, 1]);
    expect(toast()).toContain('None of your GitHub accounts');
  });

  it('leaves the page alone when it cannot find out what the tab has tried', async () => {
    showPage({ notFound: true });
    const github = stubGitHub();
    extension.runtime.sendMessage.mockResolvedValue(undefined);
    await load();
    expect(github.switchedTo()).toEqual([]);
    expect(isCovered()).toBe(false);
  });

  it('does not reload when the switch cannot be remembered', async () => {
    showPage({ notFound: true });
    stubGitHub();
    const answer = extension.runtime.sendMessage.getMockImplementation();
    extension.runtime.sendMessage.mockImplementation(async (message) =>
      (message as { name?: string }).name ? false : answer?.(message),
    );
    vi.spyOn(console, 'warn').mockReturnValue();
    await load();
    expect(navigation.reload).not.toHaveBeenCalled();
    expect(toast()).toContain("Couldn't switch account automatically");
  });

  it('survives GitHub changing its endpoints', async () => {
    showPage({ notFound: true });
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    const warn = vi.spyOn(console, 'warn').mockReturnValue();
    await load();
    expect(warn).toHaveBeenCalled();
    expect(toast()).toContain("Couldn't switch account automatically");
    expect(isCovered()).toBe(false);
  });
});

describe('on a page that works', () => {
  it('remembers the account that was found', async () => {
    showPage({ login: 'work' });
    await setState('attempt', { ...newAttempt(url, 'me', Date.now()), tried: ['me'] });
    stubGitHub();
    await load();
    expect((await store.loadSettings()).rules).toEqual({
      acme: { login: 'work', source: 'learned' },
    });
    expect(toast()).toBe('Remembered: acme opens with @work');
  });

  it('reports the account and keeps the account list up to date', async () => {
    showPage();
    const github = stubGitHub();
    await load();
    expect(lastReport()).toEqual({
      type: 'report',
      login: 'me',
      page: { nonce: 'nonce-1', release: 'release-1' },
      allow: false,
    });
    expect(await store.loadSettings()).toMatchObject({ accounts: ['me', 'work'] });
    await load();
    expect(github.lists()).toBe(1);
  });

  it('ignores a failing account list, which is only a cache', async () => {
    showPage();
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    await load();
    expect(toast()).toBeNull();
  });

  it('follows a saved rule', async () => {
    await store.setRule('acme', 'work', 'manual');
    showPage();
    stubGitHub();
    await load();
    expect(navigation.reload).toHaveBeenCalledOnce();
  });

  it('says so when the rule’s account is not signed in', async () => {
    await store.setRule('acme', 'gone', 'manual');
    showPage();
    stubGitHub();
    await load();
    expect(toast()).toContain('Your rule uses @gone');
  });

  it('goes to the company sign-in page only when a rule asks for that account', async () => {
    const sso = { reason: 'emu_sso_redirect', redirect_to: 'https://idp.example/' };
    stubGitHub({ switches: { 2: sso } });
    showPage({ notFound: true });
    await load();
    expect(navigation.assign).not.toHaveBeenCalled();

    await setState('gaveUp', null);
    await store.setRule('acme', 'work', 'manual');
    await load();
    expect(navigation.assign).toHaveBeenCalledWith('https://idp.example/');
  });
});

describe('pages it leaves alone', () => {
  it.each([
    ['nobody is signed in', { login: null, notFound: true }],
    ['the page has no owner', { url: 'https://github.com/settings/x', notFound: true }],
  ])('does nothing when %s', async (_, options) => {
    showPage(options);
    const github = stubGitHub();
    await load();
    expect(github.switchedTo()).toEqual([]);
  });

  it('does nothing when turned off', async () => {
    await store.setEnabled(false);
    showPage({ notFound: true });
    const github = stubGitHub();
    await load();
    expect(github.requests).toEqual([]);
  });
});

describe('switching by hand', () => {
  const pressOn = (id: string, event: Event) => document.getElementById(id)?.dispatchEvent(event);

  it.each([
    ['a click', new MouseEvent('click', { bubbles: true })],
    ['the Enter key', new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })],
  ])('with %s is respected on that owner’s pages', async (_, event) => {
    await store.setRule('acme', 'work', 'manual');
    showPage({ login: 'work' });
    const github = stubGitHub();
    await load();
    pressOn('pick', event);
    expect(lastReport()).toEqual({ type: 'report', allow: true });

    showPage({ login: 'me' });
    await load();
    expect(github.switchedTo()).toEqual([]);
    expect(lastReport()).toMatchObject({ allow: true });

    showPage({ url: 'https://github.com/other/repo' });
    await load();
    expect(remembered('manual')).toBeNull();
  });

  it('ignores other clicks, other keys and pages without an owner', async () => {
    showPage();
    stubGitHub();
    await load();
    pressOn('text', new MouseEvent('click', { bubbles: true }));
    pressOn('pick', new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    document.dispatchEvent(new MouseEvent('click'));
    showPage({ url: 'https://github.com/' });
    pressOn('pick', new MouseEvent('click', { bubbles: true }));
    expect(remembered('manual')).toBeNull();
  });
});

describe('navigation without a full load', () => {
  it.each(['turbo:load', 'soft-nav:end'])('checks again after %s', async (type) => {
    showPage();
    const github = stubGitHub();
    await load();
    showPage({ url: 'https://github.com/other/private', notFound: true });
    document.dispatchEvent(new Event(type));
    await idle();
    expect(github.switchedTo()).toEqual([2]);
  });

  it('restores the page when it comes back from the back/forward cache', async () => {
    showPage({ notFound: true });
    stubGitHub();
    await load();
    const pageshow = (persisted: boolean) =>
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    pageshow(false);
    expect(isCovered()).toBe(true);
    pageshow(true);
    expect(isCovered()).toBe(false);
    expect(toast()).toBeNull();
  });
});

describe('while the page is still loading', () => {
  beforeEach(() => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  });
  const finishParsing = () => document.dispatchEvent(new Event('DOMContentLoaded'));

  it('switches as soon as the 404 arrives', async () => {
    showPage({ login: null });
    const github = stubGitHub();
    await load();
    showPage({ notFound: true });
    await idle();
    expect(github.switchedTo()).toEqual([2]);
  });

  it('waits for the whole page before learning from it', async () => {
    await setState('attempt', { ...newAttempt(url, 'me', Date.now()), tried: ['me'] });
    showPage({ login: null });
    stubGitHub();
    await load();
    showPage({ login: 'work' });
    await idle();
    document.body.append('more of the same page');
    await idle();
    expect((await store.loadSettings()).rules).toEqual({});
    finishParsing();
    await idle();
    expect((await store.loadSettings()).rules).toHaveProperty('acme');
  });

  it('does not lose the page when parsing ends during an early check', async () => {
    showPage({ login: null });
    stubGitHub();
    await load();
    const { promise, resolve } = Promise.withResolvers<Record<string, unknown>>();
    extension.storage.local.get.mockReturnValueOnce(promise);
    showPage();
    await Promise.resolve();
    finishParsing();
    resolve({});
    await new Promise((done) => setTimeout(done, 60));
    expect(lastReport()).toMatchObject({ login: 'me' });
  });
});

describe('the stepping stone', () => {
  const href = `${url}/issues?q=1#issuecomment-7`;

  async function loadSteppingStone() {
    await store.setRule('acme', 'work', 'learned');
    await store.setAccounts('me', [{ login: 'work', sessionId: 2 }]);
    await store.saveReport({ login: 'me', page: { nonce: 'saved', release: null } });
    showPage({ url: `https://github.com/robots.txt?gas=${href}`, login: null });
    await load();
  }

  it('switches first and then opens the full address', async () => {
    const github = stubGitHub();
    await loadSteppingStone();
    expect(github.requests[0]?.headers).toMatchObject({ 'X-Fetch-Nonce': 'saved' });
    expect(navigation.replace).toHaveBeenCalledWith(href);
    expect(lastReport()).toEqual({ type: 'report', login: 'work', allow: true, earlyOk: true });
    expect(remembered('attempt')).toMatchObject({
      url: `${url}/issues?q=1`,
      start: 'me',
      switches: 1,
    });
  });

  it.each([
    ['refuses', () => stubGitHub({ switches: {} })],
    ['cannot be reached', () => vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))],
  ])('opens the page anyway when GitHub %s', async (_, stub) => {
    stub();
    await loadSteppingStone();
    expect(navigation.replace).toHaveBeenCalledWith(href);
    expect(lastReport()).toMatchObject({ earlyOk: false, allow: true });
    expect(remembered('attempt')).toBeNull();
  });

  it('opens the page when the rule was removed in the meantime', async () => {
    const github = stubGitHub();
    showPage({ url: `https://github.com/robots.txt?gas=${href}`, login: null });
    await load();
    expect(github.requests).toEqual([]);
    expect(navigation.replace).toHaveBeenCalledWith(href);
  });

  it('does not loop when the background is gone', async () => {
    stubGitHub();
    extension.runtime.sendMessage.mockRejectedValue(new Error('No receiver'));
    await loadSteppingStone();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(toast()).toContain('not responding');
  });

  it('does not wait forever for a background that never answers', async () => {
    stubGitHub();
    extension.runtime.sendMessage.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    const loading = loadSteppingStone();
    await vi.advanceTimersByTimeAsync(5000);
    await loading;
    expect(toast()).toContain('not responding');
  });
});
