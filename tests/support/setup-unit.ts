import { beforeEach } from 'vitest';
import { createFakeExtensionApi } from './fake-extension-api.ts';

export const extension = createFakeExtensionApi();
Object.assign(globalThis, { chrome: extension });

beforeEach(() => {
  extension.reset();
  sessionStorage.clear();
  document.head.replaceChildren();
  document.body.replaceChildren();
});
