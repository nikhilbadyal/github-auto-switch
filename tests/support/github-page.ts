import { vi } from 'vitest';

interface PageOptions {
  url?: string;
  login?: string | null;
  notFound?: boolean;
}

/** Puts the parts of a github.com page that the extension looks at into the document. */
export function showPage({
  url = 'https://github.com/acme/api',
  login = 'me',
  notFound = false,
}: PageOptions = {}): void {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  document.title = notFound ? 'Page not found · GitHub' : 'acme/api';
  document.head.innerHTML =
    login === null
      ? ''
      : `<meta name="user-login" content="${login}">
         <meta name="fetch-nonce" content="nonce-1"><meta name="release" content="release-1">`;
  document.body.innerHTML = `
    ${notFound ? '<img data-static-error-asset="404-illustration" alt="404">' : ''}
    <ul><li id="pick" data-telemetry-action="global.user_menu.switch_account"><b>work</b></li></ul>
    <p id="text">text</p>`;
}

interface GitHubOptions {
  /** Session ids by login; null means that account has to sign in again. */
  others?: Record<string, number | null>;
  /** Replies of /switch_account by session id. Everything else is refused. */
  switches?: Record<number, object>;
}

/** Replaces `fetch` with GitHub's two account endpoints. */
export function stubGitHub({
  others = { work: 2 },
  switches = { 2: { success: true } },
}: GitHubOptions = {}) {
  const requests: { path: string; headers: Record<string, string>; sessionId?: number }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (
        href: string,
        { headers, body }: { headers: Record<string, string>; body?: FormData },
      ) => {
        const path = new URL(href).pathname;
        if (path === '/_side-panels/user.json') {
          requests.push({ path, headers });
          const stashedAccounts = Object.entries(others).map(([login, userSessionId]) => ({
            login,
            userSessionId,
          }));
          return Response.json({ stashedAccounts });
        }
        const sessionId = Number(body?.get('user_session_id'));
        requests.push({ path, headers, sessionId });
        const reply = switches[sessionId];
        return Response.json(reply ?? { error: 'refused' }, { status: reply ? 200 : 422 });
      },
    ),
  );
  return {
    requests,
    switchedTo: () => requests.flatMap(({ sessionId }) => sessionId ?? []),
    lists: () => requests.filter(({ path }) => path.endsWith('user.json')).length,
  };
}
