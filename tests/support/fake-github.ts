// A stand-in for github.com, reached through a local proxy so the browser believes it is the
// real host. Markup and endpoints mirror what github.com served in December 2026.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net, { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';

type Login = 'me' | 'work';

export interface FakeGitHubState {
  login: Login;
  /** Who can see an owner ("acme") or an exact path ("/acme/api"). Everyone if not listed. */
  access: Record<string, Login[]>;
  /** Accounts that have to sign in again. */
  expired: Login[];
  /** Refuse switches that come from the stepping stone. */
  refuseStones: boolean;
  /** Milliseconds each request takes. */
  delay: number;
  // What happened:
  switches: Login[];
  rejected: string[][];
  views: string[];
  lists: number;
  stones: number;
  /** How often a 404 was actually visible. */
  shown404: number;
}

const initialState = (): FakeGitHubState => ({
  login: 'me',
  access: {},
  expired: [],
  refuseStones: false,
  delay: 0,
  switches: [],
  rejected: [],
  views: [],
  lists: 0,
  stones: 0,
  shown404: 0,
});

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function startFakeGitHub() {
  const dir = mkdtempSync(join(tmpdir(), 'fake-github-'));
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      '/CN=github.com',
      '-addext',
      'subjectAltName=DNS:github.com',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  );

  const sessions: Record<Login, number> = { me: 11, work: 22 };
  const logins = Object.keys(sessions) as Login[];
  const state = initialState();

  const server = https.createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    async (req, res) => {
      const { pathname } = new URL(req.url ?? '/', 'https://github.com');
      const json = (status: number, value: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(value));
      };

      if (pathname === '/shown-404') {
        state.shown404++;
        res.writeHead(204).end();
        return;
      }
      // `delay` imitates the network: once per request, and more for GitHub's many scripts.
      // The real robots.txt is a static file and took about 50ms where other pages took 300ms.
      if (state.delay && pathname !== '/switch_account') {
        const factors: Record<string, number> = { '/slow.js': 3, '/robots.txt': 1 / 6 };
        const factor = factors[pathname] ?? 1;
        await sleep(state.delay * factor);
      }
      if (pathname === '/robots.txt') {
        state.stones++;
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('User-agent: *');
        return;
      }
      if (pathname === '/slow.js') {
        res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
        res.end();
        return;
      }

      if (pathname === '/_side-panels/user.json') {
        state.lists++;
        const stashedAccounts = logins
          .filter((login) => login !== state.login)
          .map((login) => ({
            login,
            name: login,
            userSessionId: state.expired.includes(login) ? null : sessions[login],
          }));
        json(200, { userStatus: null, stashedAccounts });
        return;
      }

      if (pathname === '/switch_account') {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', async () => {
          await sleep(state.delay);
          const id = Number(body.match(/name="user_session_id"\r\n\r\n(\d+)/)?.[1]);
          const login = logins.find((name) => sessions[name] === id);
          const h = req.headers;
          const problems = [
            req.method !== 'POST' && 'method',
            h.origin !== 'https://github.com' && `origin=${h.origin}`,
            h['sec-fetch-site'] !== 'same-origin' && `sec-fetch-site=${h['sec-fetch-site']}`,
            h['github-verified-fetch'] !== 'true' && 'verified-fetch',
            h['x-requested-with'] !== 'XMLHttpRequest' && 'x-requested-with',
            h['x-fetch-nonce'] !== 'nonce-1' && 'nonce',
            !/session=1/.test(h.cookie ?? '') && 'cookie',
            !login && 'session id',
            login && state.expired.includes(login) && 'expired',
            state.refuseStones && h.referer?.includes('robots.txt') && 'stepping stone',
          ].filter((problem) => typeof problem === 'string');
          if (problems.length > 0 || !login) {
            state.rejected.push(problems);
            return json(422, { error: 'rejected', reason: problems.join() });
          }
          state.login = login;
          state.switches.push(login);
          json(200, { success: true });
        });
        return;
      }

      if (pathname === '/favicon.ico') {
        res.writeHead(204).end();
        return;
      }

      const owner = pathname.split('/')[1];
      const allowed = state.access[pathname] ?? state.access[owner ?? ''] ?? ['me', 'work'];
      const visible = allowed.includes(state.login);
      state.views.push(`${state.login} ${pathname} ${visible ? 200 : 404}`);
      res.writeHead(visible ? 200 : 404, {
        'content-type': 'text/html',
        'set-cookie': 'session=1; Secure; Path=/',
      });
      res.end(`<!doctype html><html><head><title>${visible ? 'Repo' : 'Page not found · GitHub'}</title>
      ${state.delay ? '<script defer src="/slow.js"></script>' : ''}
      <meta name="fetch-nonce" content="nonce-1"><meta name="user-login" content="${state.login}">
      <script>
        // github.com empties the tab's sessionStorage when the signed-in account has changed.
        if (localStorage.getItem('login') !== '${state.login}') sessionStorage.clear();
        localStorage.setItem('login', '${state.login}');
      </script></head>
      <body><h1>${visible ? `Hello ${state.login}` : 'Nope'}</h1>
      ${visible ? '' : '<img data-static-error-asset="404-illustration" alt="404">'}
      <a id="link" href="/acme/linked?a=1&b=2#L5">link</a>
      <ul><li tabindex="0" id="pick" data-telemetry-action="global.user_menu.switch_account">switch by hand</li></ul>
      ${
        visible
          ? ''
          : `<script>requestAnimationFrame(function look() {
        if (getComputedStyle(document.querySelector('h1')).visibility === 'visible') fetch('/shown-404');
        else requestAnimationFrame(look);
      })</script>`
      }
      </body></html>`);
    },
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

  // Sends github.com to the fake server and refuses everything else.
  const proxy = http.createServer((_, res) => res.writeHead(502).end());
  const tunnels = new Set<Duplex>();
  proxy.on('connect', (req, client) => {
    client.on('error', () => {});
    if (req.url !== 'github.com:443') {
      client.end('HTTP/1.1 502 Blocked\r\n\r\n');
      return;
    }
    const upstream = net.connect((server.address() as AddressInfo).port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n');
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => client.destroy());
    for (const socket of [client, upstream]) {
      tunnels.add(socket);
      socket.on('close', () => tunnels.delete(socket));
    }
  });
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));

  return {
    state,
    proxyPort: (proxy.address() as AddressInfo).port,
    reset: (changes: Partial<FakeGitHubState> = {}) => {
      Object.assign(state, initialState(), changes);
    },
    close() {
      // Browsers open spare connections that never send a request; they would keep Node alive.
      for (const socket of tunnels) socket.destroy();
      proxy.close();
      proxy.closeAllConnections();
      server.close();
      server.closeAllConnections();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
