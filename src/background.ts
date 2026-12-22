// Keeps the browser's redirect rules in step with the saved list. A page of a saved owner that
// would load with the wrong account goes to a tiny github.com page first, where the content
// script switches and then opens the real page. So the 404 is never requested.
import type { ReportMessage } from './content/content-script.ts';
import { redirectRules } from './core/rules.ts';
import { api } from './platform/api.ts';
import { affectsRedirects, loadSettings, saveReport } from './platform/store.ts';

const ALLOW_TAB_PRIORITY = 100;

const isReport = (message: unknown): message is ReportMessage =>
  (message as ReportMessage | null)?.type === 'report';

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
    if (!isReport(message) || tabId === undefined) return false;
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
  api.tabs.onRemoved.addListener((tabId) => void inOrder(() => allowTab(tabId, false)));
  api.runtime.onInstalled.addListener(() => void inOrder(updateRedirects));
  api.runtime.onStartup.addListener(() => void inOrder(updateRedirects));
}
