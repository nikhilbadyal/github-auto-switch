// Firefox and Safari call it `browser`, Chromium browsers `chrome`. With Manifest V3 both
// return promises, so the rest of the code can treat them as the same thing.
const scope = globalThis as unknown as { browser?: typeof chrome; chrome: typeof chrome };

export const api = scope.browser ?? scope.chrome;
