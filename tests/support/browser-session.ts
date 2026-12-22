// Loads the built extension into a real browser with a temporary profile.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer, { type Browser } from 'puppeteer-core';
import { type BrowserName, requireBrowser } from './browsers.ts';
import { startFakeGitHub } from './fake-github.ts';

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const QUIET_MS = 1200;

function launchChrome(proxyPort: number): Promise<Browser> {
  return puppeteer.launch({
    executablePath: requireBrowser('chrome'),
    pipe: true,
    enableExtensions: true,
    acceptInsecureCerts: true,
    args: [`--proxy-server=127.0.0.1:${proxyPort}`, '--ignore-certificate-errors'],
  });
}

function launchFirefox(proxyPort: number, home: string): Promise<Browser> {
  return puppeteer.launch({
    browser: 'firefox',
    executablePath: requireBrowser('firefox'),
    env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home },
    acceptInsecureCerts: true,
    extraPrefsFirefox: {
      'network.proxy.type': 1,
      'network.proxy.ssl': '127.0.0.1',
      'network.proxy.ssl_port': proxyPort,
      'network.stricttransportsecurity.preloadlist': false,
      'security.cert_pinning.enforcement_level': 0,
    },
  });
}

export async function startSession(name: BrowserName) {
  const home = mkdtempSync(join(tmpdir(), 'gas-home-')); // keeps Firefox out of the real profile
  mkdirSync(join(home, 'Library'));
  const github = await startFakeGitHub();
  const browser = await (name === 'chrome'
    ? launchChrome(github.proxyPort)
    : launchFirefox(github.proxyPort, home));
  const extension = await browser.installExtension(
    new URL(`../../dist/${name}`, import.meta.url).pathname,
  );
  let page = await browser.newPage();

  return {
    github,
    browser,
    extensionId: extension.id,
    page: () => page,
    async newTab() {
      await page.close();
      page = await browser.newPage();
    },
    /** Opens a page and waits until the extension has stopped reloading it. */
    async open(path: string) {
      // The extension may leave before the first load ends, which counts as a failed navigation.
      await page.goto(`https://github.com${path}`, { waitUntil: 'load' }).catch(() => {});
      for (let seen = -1; seen !== github.state.views.length; ) {
        seen = github.state.views.length;
        await sleep(QUIET_MS);
      }
      return page.evaluate(() => ({
        heading: document.querySelector('h1')?.textContent,
        toast: document.getElementById('gas-toast')?.textContent,
        url: location.href,
      }));
    },
    async close() {
      await browser.close();
      github.close();
      await sleep(1000); // Firefox can still be writing for a moment after it closes
      // macOS adds a "deny delete" rule to the Downloads folder Firefox creates in there.
      if (process.platform === 'darwin') execFileSync('chmod', ['-RN', home]);
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

export type Session = Awaited<ReturnType<typeof startSession>>;
