import { findRule, learn, type Rules, type RuleUpdate } from './rules.ts';
import { sameLogin, type Target } from './targets.ts';

const ATTEMPT_TTL_MS = 10 * 60 * 1000; // long enough to survive an SSO detour

export interface Page {
  url: string;
  login: string;
  notFound: boolean;
}

/** What a tab has already tried for one address. It survives reloads. */
export interface Attempt {
  url: string;
  /** The account to go back to if nothing works. */
  start: string;
  /** Accounts that got a 404. */
  tried: string[];
  switches: number;
  returning: boolean;
  at: number;
}

export interface Account {
  login: string;
  /** null when GitHub needs this account to sign in again. */
  sessionId: number | null;
}

export type Decision =
  | { type: 'none'; attempt: Attempt | null }
  | { type: 'learn'; save: RuleUpdate }
  | { type: 'switch'; prefer: string | null; attempt: Attempt };

interface DecideInput {
  page: Page;
  target: Target;
  rules: Rules;
  attempt: Attempt | null;
  now: number;
}

const includesLogin = (logins: string[], login: string) =>
  logins.some((other) => sameLogin(other, login));

export function newAttempt(url: string, start: string, now: number): Attempt {
  return { url, start, tried: [], switches: 0, returning: false, at: now };
}

/** Decides what to do with a page that has loaded, or is loading. */
export function decide({ page, target, rules, attempt, now }: DecideInput): Decision {
  const running = attempt?.url === page.url && now - attempt.at < ATTEMPT_TTL_MS ? attempt : null;
  const rule = findRule(rules, target);

  if (!page.notFound) {
    if (running) {
      const found =
        running.tried.length > 0 && !running.returning && !includesLogin(running.tried, page.login);
      const save = found ? learn(rules, target, page.login) : null;
      return save ? { type: 'learn', save } : { type: 'none', attempt: null };
    }
    if (rule && !sameLogin(rule.login, page.login)) {
      return {
        type: 'switch',
        prefer: rule.login,
        attempt: newAttempt(page.url, page.login, now),
      };
    }
    return { type: 'none', attempt: null };
  }

  const next = running ?? newAttempt(page.url, page.login, now);
  if (next.returning) return { type: 'none', attempt: next };
  const tried = includesLogin(next.tried, page.login) ? next.tried : [...next.tried, page.login];
  return { type: 'switch', prefer: rule?.login ?? null, attempt: { ...next, tried } };
}

interface PickInput {
  accounts: Account[];
  attempt: Attempt;
  prefer: string | null;
  currentLogin: string;
}

export interface Pick {
  login: string;
  sessionId: number;
  returning: boolean;
}

/** Chooses the account to switch to, or null when there is nothing left to try. */
export function pickAccount({ accounts, attempt, prefer, currentLogin }: PickInput): Pick | null {
  const usable = accounts.flatMap(({ login, sessionId }) =>
    sessionId === null ? [] : [{ login, sessionId }],
  );
  const isPreferred = ({ login }: { login: string }) => prefer !== null && sameLogin(login, prefer);

  const untried = usable.filter(({ login }) => !includesLogin(attempt.tried, login));
  // Before any 404 this is a rule switch, so only the rule's own account will do.
  const candidates = attempt.tried.length > 0 ? untried : untried.filter(isPreferred);
  const next = candidates.find(isPreferred) ?? candidates[0];
  // Every account once and the way back, plus one retry in case another tab interfered.
  if (next && attempt.switches <= usable.length + 1) return { ...next, returning: false };

  if (sameLogin(attempt.start, currentLogin)) return null;
  const home = usable.find(({ login }) => sameLogin(login, attempt.start));
  return home ? { ...home, returning: true } : null;
}
