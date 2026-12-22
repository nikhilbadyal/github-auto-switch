import { describe, expect, it } from 'vitest';
import { type Attempt, decide, newAttempt, pickAccount } from '../../src/core/attempts.ts';
import type { Rules } from '../../src/core/rules.ts';

const url = 'https://github.com/acme/api';
const target = { owner: 'acme', repo: 'api' };
const work: Rules = { acme: { login: 'work', source: 'learned' } };
const page = { url, login: 'me', notFound: false };

describe('decide', () => {
  it('switches a working page when a rule names another account', () => {
    const decision = decide({ page, target, rules: work, attempt: null, now: 1 });
    expect(decision).toMatchObject({ type: 'switch', prefer: 'work' });
  });

  it.each([
    ['no rule exists', 'me', {}],
    ['the rule names this account', 'Work', work],
  ])('leaves a working page alone when %s', (_, login, rules) => {
    const decision = decide({ page: { ...page, login }, target, rules, attempt: null, now: 1 });
    expect(decision).toEqual({ type: 'none', attempt: null });
  });

  it('does not repeat a rule switch that had no effect', () => {
    const attempt = { ...newAttempt(url, 'me', 1), switches: 1 };
    expect(decide({ page, target, rules: work, attempt, now: 2 }).type).toBe('none');
  });

  it.each([
    ['another page', { ...newAttempt('https://github.com/x/y', 'work', 1), returning: true }, 2],
    ['long ago', { ...newAttempt(url, 'work', 1), returning: true }, 60 * 60 * 1000],
  ])('ignores an attempt from %s', (_, attempt, now) => {
    const missing = { ...page, notFound: true };
    const decision = decide({ page: missing, target, rules: {}, attempt, now });
    expect(decision).toMatchObject({ type: 'switch', attempt: { start: 'me', tried: ['me'] } });
  });
});

describe('pickAccount', () => {
  const accounts = [
    { login: 'work', sessionId: 2 },
    { login: 'third', sessionId: 3 },
  ];

  it('never swaps in an unrelated account for a rule', () => {
    const attempt = newAttempt(url, 'me', 1);
    expect(pickAccount({ accounts, attempt, prefer: 'gone', currentLogin: 'me' })).toBeNull();
  });

  it('stops after too many switches, even if accounts look untried', () => {
    const attempt = { ...newAttempt(url, 'me', 1), tried: ['me'], switches: 9 };
    expect(pickAccount({ accounts, attempt, prefer: null, currentLogin: 'me' })).toBeNull();
  });

  it('stays put when the first account is no longer available', () => {
    const attempt = { ...newAttempt(url, 'gone', 1), tried: ['gone', 'work', 'third', 'me'] };
    expect(pickAccount({ accounts, attempt, prefer: null, currentLogin: 'me' })).toBeNull();
  });
});

interface Visit {
  visibleTo: string[];
  rules?: Rules;
  accounts?: string[];
  expired?: string[];
}

/** Plays every reload of one visit, starting as `me`. */
function visit({ visibleTo, rules = {}, accounts = ['me', 'work', 'third'], expired = [] }: Visit) {
  let login = 'me';
  let attempt: Attempt | null = null;
  const path = [login];
  for (let now = 0; now < 20; now++) {
    const current = { url, login, notFound: !visibleTo.includes(login) };
    const decision = decide({ page: current, target, rules, attempt, now });
    if (decision.type === 'learn') return { path, saved: decision.save };
    if (decision.type === 'none') return { path, saved: null };
    const others = accounts
      .filter((name) => name !== login)
      .map((name) => ({ login: name, sessionId: expired.includes(name) ? null : 1 }));
    const pick = pickAccount({ ...decision, accounts: others, currentLogin: login });
    if (!pick) return { path, saved: null };
    attempt = {
      ...decision.attempt,
      returning: pick.returning,
      switches: decision.attempt.switches + 1,
    };
    login = pick.login;
    path.push(login);
  }
  throw new Error(`Endless loop: ${path}`);
}

describe('a whole visit', () => {
  it('finds the account that works and saves it', () => {
    expect(visit({ visibleTo: ['work'] })).toEqual({
      path: ['me', 'work'],
      saved: { key: 'acme', login: 'work' },
    });
  });

  it('tries every account', () => {
    expect(visit({ visibleTo: ['third'] }).path).toEqual(['me', 'work', 'third']);
  });

  it('tries the saved account first', () => {
    const rules: Rules = { acme: { login: 'third', source: 'manual' } };
    expect(visit({ visibleTo: ['third'], rules }).path).toEqual(['me', 'third']);
  });

  it('returns to the first account when nobody can see the page', () => {
    expect(visit({ visibleTo: [] })).toEqual({ path: ['me', 'work', 'third', 'me'], saved: null });
  });

  it('skips accounts whose session has expired', () => {
    expect(visit({ visibleTo: ['work'], expired: ['work'] }).path).toEqual(['me', 'third', 'me']);
  });

  it('does nothing with a single account', () => {
    expect(visit({ visibleTo: [], accounts: ['me'] }).path).toEqual(['me']);
  });

  it('turns a wrong owner rule into a repo exception', () => {
    expect(visit({ visibleTo: ['me'], rules: work })).toEqual({
      path: ['me', 'work', 'me'],
      saved: { key: 'acme/api', login: 'me' },
    });
  });
});
