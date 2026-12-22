import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Session, startSession } from '../support/browser-session.ts';
import type { BrowserName } from '../support/browsers.ts';

/** Switching after a page has loaded. The tests build on each other's saved rule for `acme`. */
export function fallbackSuite(name: BrowserName): void {
  describe(`${name}: switching from a loaded page`, () => {
    let session: Session;
    beforeAll(async () => {
      session = await startSession(name);
    });
    afterAll(() => session?.close());

    it('finds the account that can see a repo and remembers it', async () => {
      const { github, open } = session;
      github.reset({ access: { acme: ['work'] } });
      const result = await open('/acme/api');
      expect(github.state.rejected).toEqual([]);
      expect(result.heading).toBe('Hello work');
      expect(result.toast).toMatch(/acme opens with @work/);
      expect(github.state.switches).toEqual(['work']);
    });

    it('never shows the 404 of a saved owner, or asks for the account list again', async () => {
      const { github, open } = session;
      github.reset({ access: { acme: ['work'] }, delay: 150 });
      expect((await open('/acme/slow')).heading).toBe('Hello work');
      expect(github.state).toMatchObject({ switches: ['work'], shown404: 0, lists: 0 });
    });

    it('opens public repos of a saved owner with its account', async () => {
      const { github, open } = session;
      github.reset();
      expect((await open('/acme/public')).heading).toBe('Hello work');
    });

    it('returns to the first account when nobody can see the page, and stops', async () => {
      const { github, open } = session;
      github.reset({ access: { ghost: [] } });
      const result = await open('/ghost/repo');
      expect(result.toast).toMatch(/None of your GitHub accounts/);
      expect(github.state).toMatchObject({ switches: ['work', 'me'], shown404: 1 });
      await open('/ghost/repo');
      expect(github.state.switches).toEqual(['work', 'me']);
    });

    it('reports an expired session', async () => {
      const { github, open } = session;
      github.reset({ access: { corp: ['work'] }, expired: ['work'] });
      expect((await open('/corp/repo')).toast).toMatch(/Couldn't check @work/);
      expect(github.state.switches).toEqual([]);
    });

    it('leaves pages without an owner alone', async () => {
      const { github, open } = session;
      github.reset({ access: { settings: [] } });
      await open('/settings/nope');
      expect(github.state.switches).toEqual([]);
    });

    // Firefox gives extension pages a random address that automation cannot look up.
    it.skipIf(name === 'firefox')('follows changes made in the popup', async () => {
      const { github, browser, extensionId, open } = session;
      const popup = await browser.newPage();
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      const ruleCount = (count: number) =>
        popup.waitForFunction(
          (n) => document.querySelectorAll('#rules li').length === n,
          {},
          count,
        );
      await ruleCount(1);

      await popup.locator('#targets').fill('zeta');
      await popup.select('#account', 'work');
      await popup.click('#add button');
      await ruleCount(2);
      github.reset();
      expect((await open('/zeta/repo')).heading).toBe('Hello work');

      await popup.click('#enabled');
      await popup.close();
      github.reset({ access: { acme: ['work'] } });
      expect((await open('/acme/api')).heading).toBe('Nope');
      expect(github.state.switches).toEqual([]);
    });
  });
}
