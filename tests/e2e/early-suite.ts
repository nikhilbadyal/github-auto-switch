import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Session, sleep, startSession } from '../support/browser-session.ts';
import type { BrowserName } from '../support/browsers.ts';

const acmeIsPrivate = { access: { acme: ['work' as const] } };

/** Switching before a page of a saved owner is requested. */
export function earlySuite(name: BrowserName): void {
  describe(`${name}: switching before a page is requested`, () => {
    let session: Session;
    beforeAll(async () => {
      session = await startSession(name);
      session.github.reset(acmeIsPrivate);
      await session.open('/acme/api'); // saves the rule
    });
    afterAll(() => session?.close());

    beforeEach(async () => {
      session.github.reset();
      await session.open('/neutral/repo'); // the extension sees that `me` is signed in
      session.github.reset(acmeIsPrivate);
    });

    it('never requests the 404 and keeps the full address', async () => {
      const { github, open } = session;
      const path = '/acme/early/issues?q=a%20b&x=1#issuecomment-7';
      const result = await open(path);
      expect(result).toMatchObject({ heading: 'Hello work', url: `https://github.com${path}` });
      expect(github.state.views).toEqual(['work /acme/early/issues 200']);
      expect(github.state.stones).toBe(1);
    });

    it('works for clicked links, and Back returns to the page with the link', async () => {
      const { github } = session;
      const page = session.page();
      await page.click('#link');
      await sleep(1500);
      expect(page.url()).toBe('https://github.com/acme/linked?a=1&b=2#L5');
      expect(github.state.views).toEqual(['work /acme/linked 200']);

      // Puppeteer's own goBack() never resolves in Firefox, even without the extension, and it
      // loses track of the tab afterwards.
      await page.evaluate(() => void setTimeout(() => history.back()));
      await sleep(1000);
      expect(await page.evaluate(() => location.href)).toBe('https://github.com/neutral/repo');
      await session.newTab();
    });

    it('still opens the page, the slower way, when GitHub refuses', async () => {
      const { github, open } = session;
      github.reset({ ...acmeIsPrivate, refuseStones: true });
      expect((await open('/acme/refused')).heading).toBe('Hello work');
      expect(github.state.views).toEqual(['me /acme/refused 404', 'work /acme/refused 200']);
    });

    it('keeps an account picked by hand until the tab moves to another owner', async () => {
      const { github, open } = session;
      github.reset({ login: 'work' });
      await open('/acme/public');
      await session.page().click('#pick');
      Object.assign(github.state, { login: 'me', stones: 0 });
      expect((await open('/acme/public')).heading).toBe('Hello me');
      expect((await open('/acme/second')).heading).toBe('Hello me');
      expect(github.state.stones).toBe(0);
      await open('/other/repo');
      expect((await open('/acme/public')).heading).toBe('Hello work');
    });

    it('learns a repo that only the other account can see', async () => {
      const { github, open } = session;
      const access = { acme: ['work' as const], '/acme/special': ['me' as const] };
      github.reset({ access });
      expect((await open('/acme/special')).heading).toBe('Hello me');
      expect(github.state.switches).toEqual(['work', 'me']);
      github.reset({ access });
      expect((await open('/acme/special')).heading).toBe('Hello me');
      expect(github.state.switches).toEqual([]);
    });
  });
}
