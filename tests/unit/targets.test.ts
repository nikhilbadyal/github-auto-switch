import { describe, expect, it } from 'vitest';
import { keyOf, parseRuleKey, parseTarget } from '../../src/core/targets.ts';

describe('parseTarget', () => {
  it.each([
    ['https://github.com/Acme/API/pull/3?x=1', 'acme/api'],
    ['https://github.com/acme/api.git', 'acme/api'],
    ['https://github.com/acme', 'acme'],
    ['https://github.com/orgs/Acme/projects/1', 'acme'],
  ])('%s belongs to %s', (href, key) => {
    const target = parseTarget(href);
    expect(target && keyOf(target)).toBe(key);
  });

  it.each([
    'https://github.com/',
    'https://github.com/settings/profile',
    'https://github.com/orgs/-bad-/people',
    'https://github.com/orgs',
    'https://gist.github.com/acme/1',
    'http://github.com/acme/api',
    'https://github.com.evil.example/acme/api',
    'not a url',
  ])('%s belongs to nobody', (href) => {
    expect(parseTarget(href)).toBeNull();
  });
});

describe('parseRuleKey', () => {
  it.each([
    ['acme', 'acme'],
    [' Acme/Api ', 'acme/api'],
    ['acme/*', 'acme'],
    ['acme/', 'acme'],
    ['emu_co', 'emu_co'],
    ['https://github.com/acme/api/issues', 'acme/api'],
    ['www.github.com/acme', 'acme'],
  ])('reads %j as %s', (text, key) => {
    expect(parseRuleKey(text)).toBe(key);
  });

  it.each(['', 'settings', 'a/b/c', 'two words', 'https://gitlab.com/acme'])(
    'rejects %j',
    (text) => {
      expect(parseRuleKey(text)).toBeNull();
    },
  );
});
