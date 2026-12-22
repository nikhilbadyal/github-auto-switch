// Everything that depends on how github.com is built. If GitHub changes, fix it here.
// These are the same requests GitHub's own avatar menu makes when you pick an account.
import type { Account } from '../core/attempts.ts';
import type { PageDetails } from './store.ts';

export const SWITCH_ITEM = '[data-telemetry-action="global.user_menu.switch_account"]';

const meta = (name: string): string | null =>
  document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content || null;

/** The signed-in account, or null when signed out or not parsed yet. */
export const currentLogin = (): string | null =>
  meta('user-login') ??
  document.querySelector<HTMLElement>('button[data-login]')?.dataset['login'] ??
  null;

/**
 * GitHub's full-page 404, which is what a repo you cannot access looks like. A missing file in
 * a repo you can see is a different page and does not count.
 */
export function isNotFoundPage(): boolean {
  if (document.querySelector('[data-static-error-asset^="404"]')) return true;
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return (
    entry?.responseStatus === 404 &&
    /^page not found/i.test(document.title) &&
    !meta('octolytics-dimension-repository_nwo')
  );
}

/** Null on addresses that are not a normal GitHub page, such as a text file. */
export const pageDetails = (): PageDetails | null =>
  document.querySelector('meta[name="user-login"]')
    ? { nonce: meta('fetch-nonce'), release: meta('release') }
    : null;

function headers(details: PageDetails | null): Record<string, string> {
  return {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(details?.nonce && { 'X-Fetch-Nonce': details.nonce }),
    ...(details?.release && { 'X-GitHub-Client-Version': details.release }),
  };
}

interface AccountList {
  stashedAccounts?: { login: string; userSessionId?: unknown }[];
}

/** The other accounts in GitHub's account switcher. */
export async function fetchOtherAccounts(): Promise<Account[]> {
  const response = await fetch('https://github.com/_side-panels/user.json', {
    credentials: 'include',
    headers: headers(pageDetails()),
  });
  if (!response.ok) throw new Error(`Account list returned ${response.status}`);
  const { stashedAccounts } = (await response.json()) as AccountList;
  if (!Array.isArray(stashedAccounts)) throw new Error('Account list has an unknown format');
  return stashedAccounts.map(({ login, userSessionId }) => ({
    login,
    sessionId: typeof userSessionId === 'number' ? userSessionId : null,
  }));
}

interface SwitchResponse {
  success?: boolean;
  reason?: string;
  redirect_to?: string;
}

export interface SwitchResult {
  ok: boolean;
  /** Where this account has to sign in first, if its company requires that. */
  ssoUrl?: string;
}

export async function switchTo(
  sessionId: number,
  details: PageDetails | null = pageDetails(),
): Promise<SwitchResult> {
  const body = new FormData();
  body.append('user_session_id', String(sessionId));
  body.append('from', 'nav_panel');
  const response = await fetch('https://github.com/switch_account', {
    method: 'POST',
    credentials: 'include',
    headers: { ...headers(details), 'GitHub-Verified-Fetch': 'true' },
    body,
  });
  const result = (await response.json().catch(() => ({}))) as SwitchResponse;
  if (response.ok && result.success) return { ok: true };
  if (result.reason === 'emu_sso_redirect' && result.redirect_to) {
    const url = URL.parse(result.redirect_to, 'https://github.com');
    if (url?.protocol === 'https:') return { ok: false, ssoUrl: url.href };
  }
  return { ok: false };
}
