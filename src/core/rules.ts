import { keyOf, parseTarget, sameLogin, type Target } from './targets.ts';

export interface Rule {
  login: string;
  source: 'learned' | 'manual';
}

/** Saved accounts by "owner" or "owner/repo". */
export type Rules = Record<string, Rule>;

/** GitHub's session id for each account; null when that session has expired. */
export type Sessions = Record<string, number | null>;

export interface RuleUpdate {
  key: string;
  login: string;
}

/** A repo rule beats its owner's rule. */
export function findRule(rules: Rules, target: Target): Rule | null {
  return rules[keyOf(target)] ?? rules[target.owner] ?? null;
}

/**
 * What to save after `login` turned out to be the account that can see `target`, or null if
 * there is nothing to change. Rules the user typed in are never replaced.
 */
export function learn(rules: Rules, target: Target, login: string): RuleUpdate | null {
  const key = keyOf(target);
  const exact = rules[key];
  if (exact) {
    return exact.source === 'manual' || sameLogin(exact.login, login) ? null : { key, login };
  }
  const owner = rules[target.owner];
  if (!owner) return { key: target.owner, login };
  // The owner is already saved with another account, so this repo is an exception.
  return sameLogin(owner.login, login) ? null : { key, login };
}

const STEPPING_STONE = 'https://github.com/robots.txt?gas=';
const MAX_REDIRECT_RULES = 900; // browsers accept at most 1000 regular expression rules

interface RedirectInput {
  rules: Rules;
  sessions: Sessions;
  current: string | null;
}

/**
 * Browser rules that send pages of saved owners to the stepping stone while `current` is not
 * their account. Accounts without a known session are left to the slower path.
 */
export function redirectRules({
  rules,
  sessions,
  current,
}: RedirectInput): chrome.declarativeNetRequest.Rule[] {
  if (!current) return [];
  const result: chrome.declarativeNetRequest.Rule[] = [];
  for (const [key, { login }] of Object.entries(rules)) {
    const isRepo = key.includes('/');
    const isWrong = !sameLogin(login, current) && sessions[login] != null;
    // A repo rule must also be able to cancel its owner's rule.
    if (!isWrong && !isRepo) continue;
    const path = (isRepo ? '' : '(?:orgs/)?') + key.replaceAll('.', '\\.');
    result.push({
      id: result.length + 1,
      priority: isRepo ? 2 : 1,
      action: isWrong
        ? { type: 'redirect', redirect: { regexSubstitution: `${STEPPING_STONE}\\1` } }
        : { type: 'allow' },
      condition: {
        regexFilter: `^(https://github\\.com/${path}(?:[/?#].*)?)$`,
        isUrlFilterCaseSensitive: false,
        resourceTypes: ['main_frame'],
        requestMethods: ['get'],
      },
    });
    if (result.length === MAX_REDIRECT_RULES) break;
  }
  return result;
}

/** The page to open after the stepping stone, or null if `href` is not a stepping stone. */
export function steppingStoneTarget(href: string): string | null {
  if (!href.startsWith(STEPPING_STONE)) return null;
  const target = href.slice(STEPPING_STONE.length);
  return parseTarget(target) ? new URL(target).href : null;
}
