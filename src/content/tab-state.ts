// What this tab remembers across the reload that follows a switch. The background keeps it:
// github.com empties the page's own sessionStorage whenever the signed-in account changes, and
// a tab that forgets which accounts it has tried goes back and forth between them forever.
import { ask, STATE_NAMES, type TabState } from '../platform/messages.ts';

const GAVE_UP_MS = 2 * 60 * 1000;

type Saved = { [K in keyof TabState]?: TabState[K] | null };

let saved: Saved = {};

/** Fetches what earlier pages in this tab saved. False means it is unknown, so do not switch. */
export async function loadState(): Promise<boolean> {
  const answer = await ask({ type: 'state' });
  if (typeof answer !== 'object' || answer === null) return false;
  saved = Object.fromEntries(STATE_NAMES.map((name) => [name, (answer as Saved)[name] ?? null]));
  return true;
}

/** As of the last loadState() and what this page has set since. */
export function getState<K extends keyof TabState>(name: K): TabState[K] | null {
  return saved[name] ?? null;
}

/** Rejects when the background did not confirm, because a reload would then start over. */
export async function setState<K extends keyof TabState>(
  name: K,
  value: TabState[K] | null,
): Promise<void> {
  if (value === null && getState(name) === null) return;
  saved = { ...saved, [name]: value };
  if ((await ask({ type: 'state', name, value })) !== true) {
    throw new Error(`Could not save "${name}" for this tab`);
  }
}

export function hasGivenUpOn(url: string): boolean {
  const gaveUp = getState('gaveUp');
  return gaveUp?.url === url && Date.now() - gaveUp.at < GAVE_UP_MS;
}
