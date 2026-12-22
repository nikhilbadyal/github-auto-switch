import type { Account } from '../core/attempts.ts';
import type { Rule, Rules, Sessions } from '../core/rules.ts';
import { api } from './api.ts';

// Each rule has its own key, so two tabs learning at once cannot overwrite each other.
const RULE_PREFIX = 'rule:';
const EARLY_PAUSE_MS = 60 * 60 * 1000;
const EARLY_MAX_FAILURES = 2;

/** Values GitHub's own client copies from the page into its requests. */
export interface PageDetails {
  nonce: string | null;
  release: string | null;
}

/** Failures of switching before a page loads. */
interface EarlyState {
  failures?: number;
  offUntil?: number;
}

interface StoredValues {
  enabled: boolean;
  accounts: string[];
  accountsAt: number;
  sessions: Sessions;
  /** The account GitHub last showed as signed in. */
  current: string | null;
  page: PageDetails;
  early: EarlyState;
}

export interface Settings extends StoredValues {
  rules: Rules;
}

/** What a tab saw. Anything left out stays as it was. */
export interface Report {
  login?: string | null | undefined;
  page?: PageDetails | undefined;
  earlyOk?: boolean | undefined;
}

const DEFAULTS: StoredValues = {
  enabled: true,
  accounts: [],
  accountsAt: 0,
  sessions: {},
  current: null,
  page: { nonce: null, release: null },
  early: {},
};

const save = (values: Partial<StoredValues>) => api.storage.local.set(values);

export async function loadSettings(): Promise<Settings> {
  const all = await api.storage.local.get(null);
  const rules: Rules = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(RULE_PREFIX)) rules[key.slice(RULE_PREFIX.length)] = value as Rule;
  }
  return { ...DEFAULTS, ...(all as Partial<StoredValues>), rules };
}

export const setEnabled = (enabled: boolean): Promise<void> => save({ enabled });

export const setRule = (key: string, login: string, source: Rule['source']): Promise<void> =>
  api.storage.local.set({ [RULE_PREFIX + key]: { login, source } satisfies Rule });

export const removeRule = (key: string): Promise<void> =>
  api.storage.local.remove(RULE_PREFIX + key);

/**
 * Saves the account names, with GitHub's session id for each so that a later switch does not
 * have to ask. The ids only work together with GitHub's own cookies.
 */
export async function setAccounts(current: string, others: Account[]): Promise<void> {
  const { sessions } = await loadSettings();
  const known: Sessions = { ...sessions };
  for (const { login, sessionId } of others) known[login] = sessionId;
  const accounts = [current, ...others.map(({ login }) => login)];
  await save({
    accounts,
    accountsAt: Date.now(),
    sessions: Object.fromEntries(
      accounts.flatMap((login) => (known[login] === undefined ? [] : [[login, known[login]]])),
    ),
  });
}

export async function saveReport({ login, page, earlyOk }: Report): Promise<void> {
  const values: Partial<StoredValues> = {};
  if (login !== undefined) values.current = login;
  if (page) values.page = page;
  if (earlyOk) values.early = {};
  if (earlyOk === false) {
    const { early } = await loadSettings();
    const failures = (early.failures ?? 0) + 1;
    // Repeated failures mean GitHub refuses it, so use the slower way for a while.
    values.early =
      failures < EARLY_MAX_FAILURES ? { failures } : { offUntil: Date.now() + EARLY_PAUSE_MS };
  }
  await save(values);
}

/** Whether a storage change can affect the browser's redirect rules. */
export const affectsRedirects = (key: string): boolean =>
  key.startsWith(RULE_PREFIX) || ['enabled', 'current', 'sessions', 'early'].includes(key);
