# Contributing

Needs Node 24 or newer.

```bash
npm install
```

This also installs the git hooks: formatting, linting and types on commit, the commit message format, and
unit tests on push.

| Command            | Does                                                            |
| ------------------ | --------------------------------------------------------------- |
| `npm run build`    | Builds `dist/chrome` and `dist/firefox`                         |
| `npm run check`    | Lint, types, unused code, and unit tests with 90% coverage      |
| `npm run test:e2e` | Runs the build in real Chrome and Firefox against a fake GitHub |
| `npm run format`   | Fixes formatting                                                |

The browser tests use temporary profiles and find installed browsers by themselves; set `CHROME` or
`FIREFOX` to use another executable.

## Pull requests

Pull requests are rebased, so every commit lands on `main` as it is and the changelog is made from the commit
messages. Each one follows [Conventional Commits](https://www.conventionalcommits.org): `feat:` and `fix:` lead
to a release, others do not. Squash fix-up commits before merging. Every pull request gets development builds,
attached to its CI run.

## Releases

A pull request titled "chore(main): release …" is kept up to date automatically. Merging it tags the
version, builds both extensions, signs their provenance and publishes the release.

## Code

| Path                     | Job                                                                       |
| ------------------------ | ------------------------------------------------------------------------- |
| `src/core/`              | Decisions: addresses, rules, what to try next. No browser or page access. |
| `src/platform/github.ts` | Everything specific to GitHub's pages and requests                        |
| `src/platform/store.ts`  | Extension storage                                                         |
| `src/content/`           | Runs on each GitHub page                                                  |
| `src/background.ts`      | Redirect rules for saved organizations                                    |
| `src/popup/`             | The list and the on/off switch                                            |
| `scripts/build.ts`       | Bundling, and the manifest for each browser                               |
