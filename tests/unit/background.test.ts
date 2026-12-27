import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startBackground } from '../../src/background.ts';
import * as store from '../../src/platform/store.ts';
import { extension } from '../support/setup-unit.ts';

const idle = () => new Promise((done) => setTimeout(done, 5));
const redirects = async () =>
  (await extension.declarativeNetRequest.getDynamicRules()).map(
    ({ condition }) => condition.regexFilter,
  );
const send = (message: unknown, sender: unknown = { tab: { id: 7 } }) =>
  new Promise((reply) => {
    const [handled] = extension.runtime.onMessage.emit(message, sender, reply);
    if (!handled) reply('ignored');
  });

beforeEach(async () => {
  startBackground();
  await store.setRule('acme', 'work', 'learned');
  await store.setAccounts('me', [{ login: 'work', sessionId: 2 }]);
  await idle();
});

describe('redirect rules', () => {
  it('appear when a page reports the wrong account and go when it is right', async () => {
    expect(await redirects()).toEqual([]);
    expect(await send({ type: 'report', login: 'me', allow: false })).toBe(true);
    expect(await redirects()).toEqual([expect.stringContaining('acme')]);
    await send({ type: 'report', login: 'work', allow: false });
    expect(await redirects()).toEqual([]);
  });

  it('follow changes made in the popup', async () => {
    await send({ type: 'report', login: 'me', allow: false });
    await store.setRule('zeta', 'work', 'manual');
    await idle();
    expect(await redirects()).toHaveLength(2);
    await store.setEnabled(false);
    await idle();
    expect(await redirects()).toEqual([]);
  });

  it('are off while GitHub refuses early switches', async () => {
    await send({ type: 'report', login: 'me', allow: true, earlyOk: false });
    expect(await redirects()).toHaveLength(1);
    await send({ type: 'report', allow: true, earlyOk: false });
    expect(await redirects()).toEqual([]);
  });

  it('are rebuilt when the browser starts and the extension updates', async () => {
    const { updateDynamicRules } = extension.declarativeNetRequest;
    updateDynamicRules.mockClear();
    extension.runtime.onStartup.emit();
    extension.runtime.onInstalled.emit();
    await idle();
    expect(updateDynamicRules).toHaveBeenCalledTimes(2);
  });

  it('are not touched by unrelated changes', async () => {
    const { updateDynamicRules } = extension.declarativeNetRequest;
    updateDynamicRules.mockClear();
    await store.saveReport({ page: { nonce: 'n', release: null } });
    await idle();
    expect(updateDynamicRules).not.toHaveBeenCalled();
  });
});

describe('allowing a tab', () => {
  it('lasts until the tab reports otherwise or closes', async () => {
    await send({ type: 'report', allow: true });
    expect(await extension.sessionRules()).toMatchObject([{ id: 7, condition: { tabIds: [7] } }]);
    await send({ type: 'report', allow: false });
    expect(await extension.sessionRules()).toEqual([]);

    await send({ type: 'report', allow: true });
    extension.tabs.onRemoved.emit(7);
    await idle();
    expect(await extension.sessionRules()).toEqual([]);
  });
});

describe('what a tab remembers', () => {
  const gaveUp = { url: 'https://github.com/acme/api', at: 1 };

  it('is kept for that tab only, until it is forgotten or the tab closes', async () => {
    expect(await send({ type: 'state' })).toEqual({ attempt: null, manual: null, gaveUp: null });
    expect(await send({ type: 'state', name: 'gaveUp', value: gaveUp })).toBe(true);
    await send({ type: 'state', name: 'manual', value: { owner: 'acme' } });
    expect(await send({ type: 'state' })).toMatchObject({ gaveUp, manual: { owner: 'acme' } });
    expect(await send({ type: 'state' }, { tab: { id: 8 } })).toMatchObject({ gaveUp: null });

    await send({ type: 'state', name: 'manual', value: null });
    expect(await send({ type: 'state' })).toMatchObject({ gaveUp, manual: null });
    extension.tabs.onRemoved.emit(7);
    await idle();
    expect(extension.session()).toEqual({});
  });

  it('refuses names it does not know and reports storage failures', async () => {
    expect(await send({ type: 'state', name: 'other', value: 1 })).toBe(false);
    extension.storage.session.get.mockRejectedValueOnce(new Error('no'));
    expect(await send({ type: 'state' })).toBeUndefined();
  });
});

describe('messages', () => {
  it.each([
    ['another kind of message', { type: 'other' }, undefined],
    ['nothing at all', null, undefined],
    ['a report that is not from a tab', { type: 'report', allow: true }, {}],
  ])('ignores %s', async (_, message, sender) => {
    expect(await send(message, sender)).toBe('ignored');
  });

  it('answers false when the browser rejects the change, and keeps working', async () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue();
    extension.declarativeNetRequest.updateSessionRules.mockRejectedValueOnce(new Error('no'));
    expect(await send({ type: 'report', allow: true })).toBe(false);
    expect(warn).toHaveBeenCalled();
    expect(await send({ type: 'report', allow: true })).toBe(true);
  });
});
