// Builds dist/<browser>. The source is shared; only the manifest differs.
//   --zip   also write dist/github-auto-switch-<version>-<browser>.zip
// Set BUILD_NUMBER and BUILD_SHA to mark a development build.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const path = (relative: string) => new URL(relative, root).pathname;

const pkg = JSON.parse(await readFile(path('package.json'), 'utf8')) as {
  version: string;
  description: string;
};
const { BUILD_NUMBER, BUILD_SHA } = process.env;
// Browsers only allow numbers here, so a development build is a fourth number.
const version = BUILD_NUMBER ? `${pkg.version}.${BUILD_NUMBER}` : pkg.version;
const label = BUILD_SHA ? `${pkg.version}-dev.${BUILD_SHA.slice(0, 7)}` : pkg.version;

const manifest = {
  manifest_version: 3,
  name: 'GitHub Auto Switch',
  version,
  description: pkg.description,
  icons: { 16: 'icons/16.png', 48: 'icons/48.png', 128: 'icons/128.png' },
  permissions: ['storage', 'activeTab', 'declarativeNetRequestWithHostAccess'],
  host_permissions: ['https://github.com/*'],
  action: { default_title: 'GitHub Auto Switch', default_popup: 'popup.html' },
  options_ui: { page: 'popup.html', open_in_tab: true },
  content_scripts: [
    { matches: ['https://github.com/*'], js: ['content.js'], run_at: 'document_start' },
  ],
};

const browsers = {
  // Chrome, Edge, Brave, Opera, Vivaldi, Arc
  chrome: {
    version_name: label,
    minimum_chrome_version: '126',
    background: { service_worker: 'background.js' },
  },
  firefox: {
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'github-auto-switch@nikhilbadyal.github.io',
        strict_min_version: '142.0',
        data_collection_permissions: { required: ['none'] },
      },
    },
  },
};

await rm(path('dist'), { recursive: true, force: true });
for (const [browser, extra] of Object.entries(browsers)) {
  const out = path(`dist/${browser}`);
  await mkdir(`${out}/icons`, { recursive: true });
  await build({
    entryPoints: ['background', 'content', 'popup'].map((name) => path(`src/entries/${name}.ts`)),
    outdir: out,
    bundle: true,
    format: 'iife',
    target: ['chrome126', 'firefox142'],
    charset: 'utf8',
    legalComments: 'none',
  });
  for (const file of ['popup.html', 'popup.css'])
    await cp(path(`src/popup/${file}`), `${out}/${file}`);
  for (const icon of Object.values(manifest.icons)) await cp(path(icon), `${out}/${icon}`);
  await writeFile(
    `${out}/manifest.json`,
    `${JSON.stringify({ ...manifest, ...extra }, null, 2)}\n`,
  );
  console.log(`dist/${browser} ${label}`);

  if (process.argv.includes('--zip')) {
    const zip = path(`dist/github-auto-switch-${label}-${browser}.zip`);
    execFileSync('zip', ['-qrX', zip, '.'], { cwd: out });
    console.log(zip.replace(path(''), ''));
  }
}
