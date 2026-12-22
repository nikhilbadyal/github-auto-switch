import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

export type BrowserName = 'chrome' | 'firefox';

const CANDIDATES: Record<BrowserName, string[]> = {
  chrome: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    `${homedir()}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ],
  firefox: [
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    `${homedir()}/Applications/Firefox.app/Contents/MacOS/firefox`,
    '/usr/bin/firefox',
  ],
};

/** The CHROME / FIREFOX variable if set, otherwise the usual install locations. */
const findBrowser = (name: BrowserName): string | undefined =>
  process.env[name.toUpperCase()] ?? CANDIDATES[name].find(existsSync);

export function requireBrowser(name: BrowserName): string {
  const path = findBrowser(name);
  if (!path) throw new Error(`${name} not found. Set ${name.toUpperCase()} to its executable.`);
  return path;
}
