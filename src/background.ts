// Keeps the browser's redirect rules in step with the saved list. A page of a saved owner that
// would load with the wrong account goes to a tiny github.com page first, where the content
// script switches and then opens the real page. So the 404 is never requested.
import { redirectRules } from './core/rules.ts';
import { api } from './platform/api.ts';
import { type ReportMessage, STATE_NAMES, type StateMessage } from './platform/messages.ts';
import { affectsRedirects, loadSettings, saveReport } from './platform/store.ts';

const ALLOW_TAB_PRIORITY = 100;

const isReport = (message: unknown): message is ReportMessage =>
  (message as ReportMessage | null)?.type === 'report';
const isState = (message: unknown): message is StateMessage =>
  (message as StateMessage | null)?.type === 'state';

// Kept here rather than in the page, where github.com erases it when the account changes.
// Session storage is forgotten when the browser closes, like the tabs themselves.
const stateKey = (tabId: number, name: string) => `tab:${tabId}:${name}`;
const stateKeys = (tabId: number) => STATE_NAMES.map((name) => stateKey(tabId, name));

/** Reads what a tab remembers, or changes one part of it. */
async function tabState(tabId: number, { name, value }: StateMessage): Promise<unknown> {
  if (name === undefined) {
    const saved = await api.storage.session.get(stateKeys(tabId));
    return Object.fromEntries(STATE_NAMES.map((n) => [n, saved[stateKey(tabId, n)] ?? null]));
  }
  if (!STATE_NAMES.includes(name)) return false;
  if (value == null) await api.storage.session.remove(stateKey(tabId, name));
  else await api.storage.session.set({ [stateKey(tabId, name)]: value });
  return true;
}

async function updateRedirects(): Promise<void> {
  const settings = await loadSettings();
  const isActive = settings.enabled && Date.now() > (settings.early.offUntil ?? 0);
  const old = await api.declarativeNetRequest.getDynamicRules();
  await api.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: old.map(({ id }) => id),
    addRules: isActive ? redirectRules(settings) : [],
  });
}

/** While allowed, a tab may open a saved owner with another account. */
async function allowTab(tabId: number, allow: boolean): Promise<void> {
  const rule: chrome.declarativeNetRequest.Rule = {
    id: tabId,
    priority: ALLOW_TAB_PRIORITY,
    action: { type: 'allow' },
    condition: { tabIds: [tabId], resourceTypes: ['main_frame'] },
  };
  await api.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: allow ? [rule] : [],
  });
}

export function startBackground(): void {
  let queue: Promise<unknown> = Promise.resolve();
  /** Rule updates remove and re-add the same ids, so they must not overlap. */
  function inOrder(task: () => Promise<void>): Promise<boolean> {
    const result = queue.then(task).then(
      () => true,
      (error: unknown) => {
        console.warn('[GitHub Auto Switch]', error);
        return false;
      },
    );
    queue = result;
    return result;
  }

  api.runtime.onMessage.addListener((message: unknown, sender, reply) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return false;
    if (isState(message)) {
      void tabState(tabId, message).then(reply, () => reply(undefined));
      return true; // reply later
    }
    if (!isReport(message)) return false;
    void inOrder(async () => {
      // Allow first: the page may already be on its way to its next address.
      await allowTab(tabId, message.allow);
      await saveReport(message);
      await updateRedirects();
    }).then(reply);
    return true; // reply later
  });
  api.storage.onChanged.addListener((changes) => {
    if (Object.keys(changes).some(affectsRedirects)) void inOrder(updateRedirects);
  });
  api.tabs.onRemoved.addListener((tabId) => {
    void inOrder(() => allowTab(tabId, false));
    void inOrder(() => api.storage.session.remove(stateKeys(tabId)));
  });
  api.runtime.onInstalled.addListener(() => void inOrder(updateRedirects));
  api.runtime.onStartup.addListener(() => void inOrder(updateRedirects));
}
