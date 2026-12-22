/** Who a github.com address belongs to, in lower case. */
export interface Target {
  owner: string;
  repo: string | null;
}

// First path segments that are GitHub features rather than an owner.
const RESERVED = new Set(
  `about account apps codespaces collections contact copilot customer-stories dashboard discussions
  enterprise enterprises events explore features gist gists github-copilot home issues join login logout
  marketplace mcp models new nonprofit notifications organizations orgs pricing projects pulls readme
  repos search security sessions settings signup site sitemap solutions sponsors spark stars
  switch_account team teams topics trending users watching`.split(/\s+/),
);

const OWNER = /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/i;
const REPO = /^[\w.-]+$/;

/** GitHub logins are case-insensitive. */
export const sameLogin = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Returns null for anything that is not a page of some owner on github.com. */
export function parseTarget(href: string): Target | null {
  const url = URL.parse(href);
  if (url?.origin !== 'https://github.com') return null;
  const [first = '', second = ''] = url.pathname.split('/').filter(Boolean);
  if (first === 'orgs') {
    return OWNER.test(second) ? { owner: second.toLowerCase(), repo: null } : null;
  }
  if (!OWNER.test(first) || RESERVED.has(first.toLowerCase())) return null;
  return {
    owner: first.toLowerCase(),
    repo: REPO.test(second) ? second.replace(/\.git$/i, '').toLowerCase() : null,
  };
}

/** The name a target is saved under: "owner" or "owner/repo". */
export const keyOf = ({ owner, repo }: Target): string => (repo ? `${owner}/${repo}` : owner);

/** Reads what people type: "owner", "owner/*", "owner/repo" or a GitHub address. */
export function parseRuleKey(text: string): string | null {
  const value = text.trim();
  let href: string;
  if (/^(https?:\/\/)?(www\.)?github\.com\//i.test(value)) {
    href = value.replace(/^(https?:\/\/)?(www\.)?/i, 'https://');
  } else if (/^[^/\s]+(\/[^/\s]*)?$/.test(value)) {
    href = `https://github.com/${value.replace(/\/\*?$/, '')}`;
  } else {
    return null;
  }
  const target = parseTarget(href);
  return target && keyOf(target);
}
