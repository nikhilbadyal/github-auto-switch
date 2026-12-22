import { describe, expect, it } from 'vitest';
import {
  findRule,
  learn,
  type Rule,
  redirectRules,
  steppingStoneTarget,
} from '../../src/core/rules.ts';

const api = { owner: 'acme', repo: 'api' };
const learned = (login: string): Rule => ({ login, source: 'learned' });
const manual = (login: string): Rule => ({ login, source: 'manual' });

describe('findRule', () => {
  it('prefers a repo rule over its owner rule', () => {
    const rules = { acme: learned('work'), 'acme/api': learned('me') };
    expect(findRule(rules, api)?.login).toBe('me');
    expect(findRule(rules, { owner: 'acme', repo: 'web' })?.login).toBe('work');
    expect(findRule(rules, { owner: 'other', repo: null })).toBeNull();
  });
});

describe('learn', () => {
  it('saves the owner first', () => {
    expect(learn({}, api, 'work')).toEqual({ key: 'acme', login: 'work' });
  });

  it('saves a repo exception when the owner uses another account', () => {
    expect(learn({ acme: manual('me') }, api, 'work')).toEqual({ key: 'acme/api', login: 'work' });
  });

  it('updates a rule it learned before', () => {
    const rules = { 'acme/api': learned('me') };
    expect(learn(rules, api, 'work')).toEqual({ key: 'acme/api', login: 'work' });
  });

  it.each([
    ['the owner rule already says so', { acme: learned('WORK') }],
    ['the repo rule already says so', { 'acme/api': learned('work') }],
    ['the user typed the repo rule in', { 'acme/api': manual('me') }],
  ])('changes nothing when %s', (_, rules) => {
    expect(learn(rules, api, 'work')).toBeNull();
  });
});

describe('redirectRules', () => {
  const rules = {
    acme: learned('work'),
    'acme/my.site': learned('me'),
    mine: learned('me'),
    gone: learned('signed-out'),
    expired: learned('old'),
  };
  const sessions = { work: 2, old: null };

  /** What a browser would do with `path`, given the rules' priorities. */
  function outcome(path: string) {
    const [winner] = redirectRules({ rules, sessions, current: 'Me' })
      .filter(({ condition }) =>
        new RegExp(condition.regexFilter ?? '', 'i').test(`https://github.com/${path}`),
      )
      .sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));
    return winner?.action.type ?? 'none';
  }

  it.each(['acme', 'Acme/api', 'acme/api/issues?q=1', 'orgs/acme/projects/1', 'acme?tab=x'])(
    'redirects %s',
    (path) => expect(outcome(path)).toBe('redirect'),
  );

  it('lets a repo exception through', () => {
    expect(outcome('acme/my.site/pulls')).toBe('allow');
    expect(outcome('acme/my-site')).toBe('redirect');
  });

  it.each(['', 'acme-two/api', 'x/acme', 'mine/a', 'gone/a', 'expired/a'])(
    'leaves /%s alone',
    (path) => expect(outcome(path)).toBe('none'),
  );

  it('does nothing while the signed-in account is unknown', () => {
    expect(redirectRules({ rules, sessions, current: null })).toEqual([]);
  });

  it('stays below the number of rules a browser accepts', () => {
    const many = Object.fromEntries(
      Array.from({ length: 1200 }, (_, i) => [`org${i}`, learned('work')]),
    );
    const result = redirectRules({ rules: many, sessions, current: 'me' });
    expect(result.length).toBeLessThan(1000);
    expect(new Set(result.map(({ id }) => id)).size).toBe(result.length);
  });
});

describe('steppingStoneTarget', () => {
  const stone = 'https://github.com/robots.txt?gas=';

  it('returns the full address, including query and fragment', () => {
    const href = 'https://github.com/a/b?x=1&y=2#L3';
    expect(steppingStoneTarget(stone + href)).toBe(href);
  });

  it.each(['https://evil.example/a/b', 'javascript:alert(1)', 'http://github.com/a/b', ''])(
    'refuses to lead to %j',
    (href) => expect(steppingStoneTarget(stone + href)).toBeNull(),
  );

  it('ignores other pages', () => {
    expect(steppingStoneTarget('https://github.com/a/b')).toBeNull();
  });
});
