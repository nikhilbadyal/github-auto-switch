import { describe, expect, it, vi } from 'vitest';
import * as github from '../../src/platform/github.ts';
import { showPage, stubGitHub } from '../support/github-page.ts';

describe('reading the page', () => {
  it('finds the account in the page head, or on the avatar button', () => {
    showPage({ login: 'me' });
    expect(github.currentLogin()).toBe('me');
    showPage({ login: null });
    expect(github.currentLogin()).toBeNull();
    document.body.innerHTML = '<button data-login="avatar"></button>';
    expect(github.currentLogin()).toBe('avatar');
  });

  it('only has request details on real GitHub pages', () => {
    showPage();
    expect(github.pageDetails()).toEqual({ nonce: 'nonce-1', release: 'release-1' });
    showPage({ login: null });
    expect(github.pageDetails()).toBeNull();
  });
});

describe('isNotFoundPage', () => {
  function respondWith(responseStatus: number, title: string, head = '') {
    showPage({ login: null });
    document.title = title;
    document.head.insertAdjacentHTML('beforeend', head);
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { responseStatus } as unknown as PerformanceEntry,
    ]);
    return github.isNotFoundPage();
  }

  it('recognizes the 404 illustration', () => {
    showPage({ notFound: true });
    expect(github.isNotFoundPage()).toBe(true);
  });

  it('recognizes the title before the illustration has arrived', () => {
    expect(respondWith(404, 'Page not found · GitHub')).toBe(true);
  });

  it('does not count a missing file in a visible repo, or a working page', () => {
    const repo = '<meta name="octolytics-dimension-repository_nwo" content="a/b">';
    expect(respondWith(404, 'File not found')).toBe(false);
    expect(respondWith(404, 'Page not found', repo)).toBe(false);
    expect(respondWith(200, 'Page not found')).toBe(false);
  });
});

describe('fetchOtherAccounts', () => {
  it('returns accounts, marking the ones that need to sign in', async () => {
    showPage();
    const { requests } = stubGitHub({ others: { work: 2, old: null } });
    expect(await github.fetchOtherAccounts()).toEqual([
      { login: 'work', sessionId: 2 },
      { login: 'old', sessionId: null },
    ]);
    expect(requests[0]?.headers).toMatchObject({ 'X-Fetch-Nonce': 'nonce-1' });
  });

  it.each([
    ['an error', new Response('', { status: 500 }), 'returned 500'],
    ['an unknown format', Response.json({}), 'unknown format'],
  ])('rejects %s', async (_, response, message) => {
    vi.stubGlobal('fetch', async () => response);
    await expect(github.fetchOtherAccounts()).rejects.toThrow(message);
  });
});

describe('switchTo', () => {
  it('sends what GitHub’s own menu sends', async () => {
    showPage();
    const { requests } = stubGitHub();
    expect(await github.switchTo(2)).toEqual({ ok: true });
    expect(requests).toEqual([
      {
        path: '/switch_account',
        sessionId: 2,
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Fetch-Nonce': 'nonce-1',
          'X-GitHub-Client-Version': 'release-1',
          'GitHub-Verified-Fetch': 'true',
        },
      },
    ]);
  });

  it('omits details it does not have', async () => {
    const { requests } = stubGitHub();
    await github.switchTo(2, { nonce: null, release: null });
    expect(requests[0]?.headers).not.toHaveProperty('X-Fetch-Nonce');
  });

  it.each([
    ['an https sign-in page', 'https://idp.example/sso', 'https://idp.example/sso'],
    ['nothing for another protocol', 'javascript:alert(1)', undefined],
  ])('returns %s when a company sign-in is needed', async (_, redirect_to, ssoUrl) => {
    stubGitHub({ switches: { 2: { reason: 'emu_sso_redirect', redirect_to } } });
    expect((await github.switchTo(2)).ssoUrl).toBe(ssoUrl);
  });

  it('reports a refusal, even without JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 422 }));
    expect(await github.switchTo(2)).toEqual({ ok: false });
  });
});
