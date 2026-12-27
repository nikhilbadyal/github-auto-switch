// What a github.com tab and the background say to each other.
import type { Attempt } from '../core/attempts.ts';
import { api } from './api.ts';
import type { Report } from './store.ts';

const ANSWER_TIMEOUT_MS = 1500;

export interface ReportMessage extends Report {
  type: 'report';
  /** Lets this tab open saved owners with another account. */
  allow: boolean;
}

/** What a tab remembers from one page to the next. */
export interface TabState {
  attempt: Attempt;
  /** The user picked an account by hand on this owner's pages. */
  manual: { owner: string };
  /** No account could open this address, so leave it alone for a while. */
  gaveUp: { url: string; at: number };
}

export const STATE_NAMES = ['attempt', 'manual', 'gaveUp'] as const satisfies (keyof TabState)[];

/** Without a name it asks for everything the tab has saved; a null value forgets that name. */
export interface StateMessage {
  type: 'state';
  name?: keyof TabState;
  value?: TabState[keyof TabState] | null;
}

/** The background's answer, or undefined if it failed or took too long. */
export async function ask(message: ReportMessage | StateMessage): Promise<unknown> {
  const { promise: timeout, resolve } = Promise.withResolvers<undefined>();
  const timer = setTimeout(resolve, ANSWER_TIMEOUT_MS);
  try {
    return await Promise.race([api.runtime.sendMessage(message), timeout]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
