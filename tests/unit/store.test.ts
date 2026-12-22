import { afterEach, describe, expect, it, vi } from 'vitest';
import * as store from '../../src/platform/store.ts';
import { extension } from '../support/setup-unit.ts';

afterEach(() => vi.useRealTimers());

describe('settings', () => {
  it('has defaults on first use', async () => {
    expect(await store.loadSettings()).toMatchObject({
      enabled: true,
      accounts: [],
      current: null,
      rules: {},
    });
  });

  it('saves, lists and removes rules', async () => {
    await store.setRule('acme', 'work', 'manual');
    await store.setRule('acme/api', 'me', 'learned');
    await store.removeRule('acme');
    const { rules } = await store.loadSettings();
    expect(rules).toEqual({ 'acme/api': { login: 'me', source: 'learned' } });
  });

  it('can be turned off', async () => {
    await store.setEnabled(false);
    expect((await store.loadSettings()).enabled).toBe(false);
  });
});

describe('setAccounts', () => {
  it('keeps the current account’s id from an earlier list and forgets removed accounts', async () => {
    await store.setAccounts('me', [
      { login: 'work', sessionId: 2 },
      { login: 'removed', sessionId: 3 },
    ]);
    await store.setAccounts('work', [{ login: 'me', sessionId: 1 }]);
    const { accounts, sessions } = await store.loadSettings();
    expect(accounts).toEqual(['work', 'me']);
    expect(sessions).toEqual({ work: 2, me: 1 });
  });
});

describe('saveReport', () => {
  it('only changes what was reported', async () => {
    await store.saveReport({ login: 'me', page: { nonce: 'n', release: 'r' } });
    await store.saveReport({});
    expect(await store.loadSettings()).toMatchObject({
      current: 'me',
      page: { nonce: 'n', release: 'r' },
    });
    await store.saveReport({ login: null });
    expect((await store.loadSettings()).current).toBeNull();
  });

  it('pauses early switching after two failures in a row', async () => {
    vi.useFakeTimers({ now: 1000 });
    await store.saveReport({ earlyOk: false });
    await store.saveReport({ earlyOk: true });
    await store.saveReport({ earlyOk: false });
    expect((await store.loadSettings()).early.offUntil).toBeUndefined();
    await store.saveReport({ earlyOk: false });
    expect((await store.loadSettings()).early.offUntil).toBeGreaterThan(Date.now());
  });
});

it('knows which changes affect the redirect rules', () => {
  expect(['rule:acme', 'current', 'sessions'].every(store.affectsRedirects)).toBe(true);
  expect(['page', 'accounts'].some(store.affectsRedirects)).toBe(false);
  expect(extension.stored()).toEqual({});
});
