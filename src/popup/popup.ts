import type { Rule } from '../core/rules.ts';
import { parseRuleKey, parseTarget, sameLogin } from '../core/targets.ts';
import { api } from '../platform/api.ts';
import * as store from '../platform/store.ts';

function find<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}

function fillAccounts(select: HTMLSelectElement, accounts: string[], selected: string): void {
  // Keep a saved account selectable even if it is no longer signed in.
  const isListed = accounts.some((name) => sameLogin(name, selected));
  const names = isListed || !selected ? accounts : [...accounts, selected];
  select.replaceChildren(
    ...names.map((name) => {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      return option;
    }),
  );
  const match = names.find((name) => sameLogin(name, selected));
  if (match) select.value = match;
}

export async function startPopup(): Promise<void> {
  const enabled = find<HTMLInputElement>('#enabled');
  const form = find<HTMLFormElement>('#add');
  const targets = find<HTMLTextAreaElement>('#targets');
  const account = find<HTMLSelectElement>('#account');
  const submit = find<HTMLButtonElement>('#add button');
  const message = find<HTMLElement>('#message');

  function say(text: string, isError = false): void {
    message.textContent = text;
    message.classList.toggle('error', isError);
  }

  function ruleRow(key: string, rule: Rule, accounts: string[]): HTMLElement {
    const name = document.createElement('span');
    name.className = 'key';
    const source = document.createElement('small');
    source.textContent = rule.source === 'learned' ? 'found automatically' : 'added by you';
    name.append(key, source);

    const select = document.createElement('select');
    select.setAttribute('aria-label', `Account for ${key}`);
    fillAccounts(select, accounts, rule.login);
    select.addEventListener('change', async () => {
      await store.setRule(key, select.value, 'manual');
      await render();
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '✕';
    remove.title = 'Remove';
    remove.setAttribute('aria-label', `Remove ${key}`);
    remove.addEventListener('click', async () => {
      await store.removeRule(key);
      await render();
    });

    const row = document.createElement('li');
    row.append(name, select, remove);
    return row;
  }

  async function render(): Promise<void> {
    const settings = await store.loadSettings();
    const hasAccounts = settings.accounts.length > 0;
    enabled.checked = settings.enabled;
    find<HTMLElement>('#no-accounts').hidden = hasAccounts;
    submit.disabled = !hasAccounts;
    fillAccounts(account, settings.accounts, account.value);
    const rules = Object.entries(settings.rules).sort(([a], [b]) => a.localeCompare(b));
    find('#rules').replaceChildren(
      ...rules.map(([key, rule]) => ruleRow(key, rule, settings.accounts)),
    );
    find<HTMLElement>('#empty').hidden = rules.length > 0;
  }

  async function addRules(): Promise<void> {
    const entries = targets.value.split(/[\s,]+/).filter(Boolean);
    if (entries.length === 0) return say('Enter an organization, a repo or a GitHub URL.', true);
    const rejected: string[] = [];
    for (const entry of entries) {
      const key = parseRuleKey(entry);
      if (key) await store.setRule(key, account.value, 'manual');
      else rejected.push(entry);
    }
    targets.value = rejected.join(', ');
    if (rejected.length > 0) say(`Not a GitHub organization or repo: ${targets.value}`, true);
    else say(entries.length === 1 ? 'Added.' : `Added ${entries.length}.`);
    await render();
  }

  enabled.addEventListener('change', () => void store.setEnabled(enabled.checked));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void addRules();
  });
  await render();

  // Suggest the owner of the page the popup was opened on (allowed by activeTab).
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const target = tab?.url ? parseTarget(tab.url) : null;
  if (target && !targets.value) targets.value = target.owner;
}
