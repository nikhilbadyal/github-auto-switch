import {
  type Account,
  type Attempt,
  type Decision,
  decide,
  newAttempt,
  type Page,
  type Pick,
  pickAccount,
} from '../core/attempts.ts';
import { findRule, type Sessions, steppingStoneTarget } from '../core/rules.ts';
import { parseTarget, sameLogin } from '../core/targets.ts';
import * as github from '../platform/github.ts';
import { ask, type ReportMessage } from '../platform/messages.ts';
import { navigation } from '../platform/navigation.ts';
import * as store from '../platform/store.ts';
import { cover, hideToast, showToast, uncover } from './page-ui.ts';
import { getState, hasGivenUpOn, loadState, setState } from './tab-state.ts';

const ACCOUNTS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const NOBODY_CAN_OPEN = 'None of your GitHub accounts can open this page.';

type SwitchDecision = Extract<Decision, { type: 'switch' }>;

/** The address without its #fragment, which GitHub never sees. */
const withoutHash = (href: string) => href.replace(/#.*$/, '');

/** Tells the background what this tab knows. False if it did not confirm. */
async function report(details: Omit<ReportMessage, 'type'>): Promise<boolean> {
  return (await ask({ type: 'report', ...details })) === true;
}

async function giveUp(url: string, message: string): Promise<void> {
  showToast(message);
  // If this cannot be saved, the page itself still remembers until it is left.
  await Promise.all([setState('attempt', null), setState('gaveUp', { url, at: Date.now() })]).catch(
    () => {},
  );
}

/** The stepping stone: switch to the saved account, then open the page that was asked for. */
async function switchBeforeLoading(href: string): Promise<void> {
  cover();
  const { rules, sessions, current, page } = await store.loadSettings();
  const target = parseTarget(href);
  const login = target && findRule(rules, target)?.login;
  const sessionId = login ? sessions[login] : null;
  let ok = false;
  if (login && sessionId != null) {
    showToast(`Switching to @${login}…`, { sticky: true });
    ok = await github.switchTo(sessionId, page).then(
      (result) => result.ok,
      () => false,
    );
  }
  if (ok && current) {
    // If this account gets a 404 after all, the normal search continues from here.
    const attempt = newAttempt(withoutHash(href), current, Date.now());
    // Without it the search simply starts from this account, which also ends.
    await setState('attempt', { ...attempt, switches: 1 }).catch(() => {});
  }
  const details = { login: ok ? login : undefined, allow: true, earlyOk: ok };
  // The tab must be allowed first, or opening the page would lead straight back here.
  if ((await report(details)) || (await report(details))) {
    navigation.replace(href);
  } else {
    showToast('GitHub Auto Switch is not responding. Reload it on the extensions page.', {
      sticky: true,
    });
  }
}

/** Runs on every github.com page. Aborting `signal` removes its listeners. */
export function startContentScript({ signal }: { signal?: AbortSignal } = {}): void {
  const listen = signal ? { signal } : {};
  let busy = false;
  let leaving = false; // a reload or redirect has started; do nothing more on this page

  /** Returns true once the page is on its way to the new account. */
  async function tryAccount(pick: Pick, { attempt, prefer }: SwitchDecision): Promise<boolean> {
    showToast(`Switching to @${pick.login}…`, { sticky: true });
    const { ok, ssoUrl } = await github.switchTo(pick.sessionId);
    // Don't send anyone to an SSO page on a guess, only when their rule asks for that account.
    const signIn = prefer && sameLogin(prefer, pick.login) ? ssoUrl : undefined;
    if (!ok && !signIn) return false;
    // Must be saved before reloading, or the next page would try this account again.
    await setState('attempt', {
      ...attempt,
      returning: pick.returning,
      switches: attempt.switches + 1,
    });
    leaving = true;
    // Without this, going back to the first account would be redirected again.
    await report({ login: ok ? pick.login : undefined, allow: true });
    if (signIn) navigation.assign(signIn);
    else navigation.reload();
    return true;
  }

  async function performSwitch(decision: SwitchDecision, page: Page, sessions: Sessions) {
    const { attempt, prefer } = decision;
    const pickFrom = (accounts: Account[]) =>
      pickAccount({ accounts, attempt, prefer, currentLogin: page.login });
    cover();

    // Fast path: use the ids from last time. Anything unusual falls through to a fresh list.
    const quick = pickFrom(
      Object.entries(sessions)
        .map(([login, sessionId]) => ({ login, sessionId }))
        .filter(({ login }) => !sameLogin(login, page.login)),
    );
    const preferenceMet =
      prefer === null ||
      [...attempt.tried, quick?.login ?? ''].some((login) => sameLogin(login, prefer));
    if (quick && !quick.returning && preferenceMet && (await tryAccount(quick, decision))) return;

    const others = await github.fetchOtherAccounts();
    await store.setAccounts(page.login, others);

    let accounts = others;
    const unavailable = others.filter((a) => a.sessionId === null).map((a) => a.login);
    for (let pick = pickFrom(accounts); pick; pick = pickFrom(accounts)) {
      if (await tryAccount(pick, decision)) return;
      const failed = pick.login;
      accounts = accounts.filter(({ login }) => login !== failed);
      unavailable.push(failed);
    }

    if (unavailable.length > 0) {
      const names = unavailable.map((login) => `@${login}`).join(', ');
      await giveUp(
        page.url,
        `Couldn't check ${names}. Sign in to it again from GitHub's avatar menu.`,
      );
    } else if (!page.notFound) {
      await giveUp(
        page.url,
        `Your rule uses @${prefer}, but that account isn't signed in to GitHub here.`,
      );
    } else if (others.length > 0) {
      await giveUp(page.url, NOBODY_CAN_OPEN);
    } else {
      await giveUp(
        page.url,
        'Only one GitHub account is signed in. Add the other from the avatar menu.',
      );
    }
  }

  async function act(decision: Decision, page: Page, sessions: Sessions): Promise<void> {
    if (decision.type === 'switch') {
      await performSwitch(decision, page, sessions);
    } else if (decision.type === 'learn') {
      await setState('attempt', null);
      const { key, login } = decision.save;
      await store.setRule(key, login, 'learned');
      showToast(`Remembered: ${key} opens with @${login}`);
    } else if (decision.attempt?.returning) {
      await giveUp(page.url, NOBODY_CAN_OPEN);
    } else {
      await setState('attempt', decision.attempt);
    }
  }

  /** `final` means the page has been parsed, so "this page works" can be trusted. */
  async function evaluate({ final }: { final: boolean }): Promise<void> {
    if (busy || leaving) return;
    const login = github.currentLogin();
    const target = parseTarget(location.href);
    if (!login || !target) return uncover();
    const page = { url: withoutHash(location.href), login, notFound: github.isNotFoundPage() };

    busy = true;
    try {
      const [settings, remembers] = await Promise.all([store.loadSettings(), loadState()]);
      // Switching without knowing what this tab has already tried could go on forever.
      if (!settings.enabled || !remembers) return;

      // The user picked this account by hand on this owner's page, so leave it alone.
      const chosen = getState('manual');
      if (chosen?.owner === target.owner) return await setState('attempt', null);
      await setState('manual', null);
      if (hasGivenUpOn(page.url)) return;

      const attempt: Attempt | null = getState('attempt');
      const decision = decide({ page, target, rules: settings.rules, attempt, now: Date.now() });
      // A 404 may not have arrived yet, but switching for a rule is safe this early.
      if (final || decision.type === 'switch') await act(decision, page, settings.sessions);
    } catch (error) {
      console.warn('[GitHub Auto Switch]', error);
      await giveUp(
        page.url,
        "Couldn't switch account automatically. Use GitHub's avatar menu instead.",
      );
    } finally {
      busy = false;
      if (!leaving) uncover();
    }
  }

  /** The page has settled, so its account is certain. */
  async function settle(): Promise<void> {
    await evaluate({ final: true });
    const page = github.pageDetails();
    if (leaving || !page) return;
    const owner = parseTarget(location.href)?.owner;
    const isManual = owner !== undefined && getState('manual')?.owner === owner;
    const allow = isManual || hasGivenUpOn(withoutHash(location.href));
    await report({ login: github.currentLogin(), page, allow });
  }

  /** Keeps the account list in the popup, and the session ids, up to date. */
  async function refreshAccounts(): Promise<void> {
    const login = github.currentLogin();
    if (leaving || !login) return;
    const { enabled, accounts, accountsAt, sessions } = await store.loadSettings();
    const isKnown =
      accounts.some((name) => sameLogin(name, login)) &&
      accounts.every((name) => sameLogin(name, login) || name in sessions);
    if (!enabled || (isKnown && Date.now() - accountsAt < ACCOUNTS_MAX_AGE_MS)) return;
    await store.setAccounts(login, await github.fetchOtherAccounts());
  }

  function rememberManualSwitch(event: Event): void {
    if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
    if (!(event.target instanceof Element) || !event.target.closest(github.SWITCH_ITEM)) return;
    const target = parseTarget(location.href);
    if (!target) return;
    void setState('manual', { owner: target.owner }).catch(() => {});
    void report({ allow: true });
  }

  /** Acts while the page is still arriving: the account and the 404 are known long before
   * DOMContentLoaded, which waits for all of GitHub's scripts. */
  function watchParsing(onParsed: () => void): void {
    let checked: boolean | undefined;
    const observer = new MutationObserver(() => {
      if (busy || !document.body || !github.currentLogin()) return;
      const notFound = github.isNotFoundPage();
      if (checked === notFound) return;
      checked = notFound;
      // Hide it now, before the browser draws it. evaluate() shows it again if it stays.
      if (notFound && parseTarget(location.href)) cover();
      void evaluate({ final: false });
    });
    observer.observe(document, { childList: true, subtree: true });
    const finish = () => {
      observer.disconnect();
      // An early check may still be running; wait for it rather than skip the page.
      if (busy) setTimeout(finish, 25);
      else onParsed();
    };
    document.addEventListener('DOMContentLoaded', finish, listen);
  }

  const steppingStone = steppingStoneTarget(location.href);
  if (steppingStone) {
    void switchBeforeLoading(steppingStone);
    return;
  }

  document.addEventListener('click', rememberManualSwitch, { capture: true, ...listen });
  document.addEventListener('keydown', rememberManualSwitch, { capture: true, ...listen });
  // GitHub changes pages without a full load through Turbo and its React router.
  document.addEventListener('turbo:load', settle, listen);
  document.addEventListener('soft-nav:end', settle, listen);
  // Coming back from an SSO page with the back button restores this page as it was left.
  window.addEventListener(
    'pageshow',
    (event) => {
      if (!event.persisted) return;
      leaving = false;
      uncover();
      hideToast();
    },
    listen,
  );

  const onReady = async () => {
    await settle();
    await refreshAccounts().catch(() => {}); // only a cache; the next page tries again
  };
  if (document.readyState === 'loading') watchParsing(onReady);
  else void onReady();
}
