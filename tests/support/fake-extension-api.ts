import { vi } from 'vitest';

type Listener<A extends unknown[]> = (...args: A) => unknown;

function fakeEvent<A extends unknown[]>() {
  const listeners = new Set<Listener<A>>();
  return {
    addListener: (listener: Listener<A>) => void listeners.add(listener),
    emit: (...args: A) => [...listeners].map((listener) => listener(...args)),
    clear: () => listeners.clear(),
  };
}

type DnrRule = chrome.declarativeNetRequest.Rule;
type RuleChange = { removeRuleIds?: number[]; addRules?: DnrRule[] };

function fakeRuleSet() {
  let rules: DnrRule[] = [];
  return {
    get: async () => rules,
    clear: () => {
      rules = [];
    },
    update: vi.fn(async ({ removeRuleIds = [], addRules = [] }: RuleChange) => {
      const kept = rules.filter(({ id }) => !removeRuleIds.includes(id));
      const ids = [...kept, ...addRules].map(({ id }) => id);
      // Browsers reject this too, so overlapping updates fail the test.
      if (new Set(ids).size !== ids.length) throw new Error('Duplicate rule id');
      rules = [...kept, ...addRules];
    }),
  };
}

/** An in-memory stand-in for the extension APIs this project uses. */
export function createFakeExtensionApi() {
  let stored: Record<string, unknown> = {};
  const dynamicRules = fakeRuleSet();
  const sessionRules = fakeRuleSet();
  const onChanged = fakeEvent<[Record<string, unknown>]>();
  const onMessage = fakeEvent<[unknown, unknown, (reply: unknown) => void]>();
  const onRemoved = fakeEvent<[number]>();
  const onInstalled = fakeEvent<[]>();
  const onStartup = fakeEvent<[]>();

  return {
    storage: {
      local: {
        get: vi.fn(async () => structuredClone(stored)),
        set: vi.fn(async (values: Record<string, unknown>) => {
          Object.assign(stored, structuredClone(values));
          onChanged.emit(values);
        }),
        remove: vi.fn(async (key: string) => {
          delete stored[key];
          onChanged.emit({ [key]: undefined });
        }),
      },
      onChanged,
    },
    runtime: {
      sendMessage: vi.fn(async (_message: unknown): Promise<unknown> => true),
      onMessage,
      onInstalled,
      onStartup,
    },
    tabs: {
      query: vi.fn(async (): Promise<{ url?: string }[]> => []),
      onRemoved,
    },
    declarativeNetRequest: {
      getDynamicRules: dynamicRules.get,
      updateDynamicRules: dynamicRules.update,
      updateSessionRules: sessionRules.update,
    },
    // Not part of the real API:
    stored: () => stored,
    sessionRules: sessionRules.get,
    reset() {
      stored = {};
      for (const part of [
        dynamicRules,
        sessionRules,
        onChanged,
        onMessage,
        onRemoved,
        onInstalled,
        onStartup,
      ]) {
        part.clear();
      }
    },
  };
}
