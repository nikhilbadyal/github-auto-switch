import type { Attempt } from '../core/attempts.ts';

const GAVE_UP_MS = 2 * 60 * 1000;

interface TabState {
  attempt: Attempt;
  /** The user picked an account by hand on this owner's pages. */
  manual: { owner: string };
  /** No account could open this address, so leave it alone for a while. */
  gaveUp: { url: string; at: number };
}

// sessionStorage belongs to one tab and survives the reload that follows a switch.
export function getState<K extends keyof TabState>(name: K): TabState[K] | null {
  try {
    return JSON.parse(sessionStorage.getItem(`gas:${name}`) ?? 'null') as TabState[K] | null;
  } catch {
    return null;
  }
}

export function setState<K extends keyof TabState>(name: K, value: TabState[K] | null): void {
  if (value === null) sessionStorage.removeItem(`gas:${name}`);
  else sessionStorage.setItem(`gas:${name}`, JSON.stringify(value));
}

export function hasGivenUpOn(url: string): boolean {
  const gaveUp = getState('gaveUp');
  return gaveUp?.url === url && Date.now() - gaveUp.at < GAVE_UP_MS;
}
