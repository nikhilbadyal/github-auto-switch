# GitHub Auto Switch

[![CI](https://github.com/nikhilbadyal/github-auto-switch/actions/workflows/ci.yml/badge.svg)](https://github.com/nikhilbadyal/github-auto-switch/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/nikhilbadyal/github-auto-switch)](https://github.com/nikhilbadyal/github-auto-switch/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A browser extension for people signed in to more than one GitHub account. When a repo 404s because
you are on the wrong account, it switches to the account that can see it and reloads the page.

- **Finds the account for you.** On a 404 it tries your other signed-in accounts, then remembers
  which one worked for that organization.
- **Switches first next time.** For saved organizations the account is switched before the page is
  requested, so there is no 404 at all.
- **You can add your own list.** Click the toolbar icon and enter organizations, repos or URLs.
  A repo entry beats an organization entry, and nothing you add is ever overwritten.

## Install

Download the zip for your browser from the
[latest release](https://github.com/nikhilbadyal/github-auto-switch/releases/latest) and unzip it.

**Chrome, Edge, Brave, Opera, Vivaldi:** open `chrome://extensions`, turn on Developer mode, choose
**Load unpacked** and select the unzipped folder.

**Firefox 142+:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and
select `manifest.json` in the unzipped folder. Firefox removes it on restart; a permanent install has to
be signed by Mozilla.

**Safari (untested):** `xcrun safari-web-extension-converter <unzipped Chrome folder>` makes an Xcode project.

To check that a zip was built by this repository:

```bash
gh attestation verify github-auto-switch-*.zip --repo nikhilbadyal/github-auto-switch
```

Both accounts must already be in GitHub's own switcher (avatar menu → Switch account → Add account).

## Good to know

- Switching affects every GitHub tab in that browser, as it does when you switch by hand.
- For a saved organization, its public repos also open with the saved account. If you pick another
  account from the avatar menu there, that tab keeps your choice until you move to another owner.
- If no account can open a page, you return to the account you started with, and that page is left
  alone for two minutes.
- Only `github.com` is handled, not gists or GitHub Enterprise Server.

## Privacy

It never reads passwords, tokens or cookies, and only talks to github.com. It stores account names,
GitHub's numeric id for each signed-in session (useless without GitHub's own cookies) and your list in
the browser's local extension storage.

## How it works

It makes the same two requests as GitHub's avatar menu: `GET /_side-panels/user.json` for the
accounts and `POST /switch_account` to switch. These are not a public API, so GitHub can change them.
If switching stops working, `src/platform/github.ts` is the only file that knows about them.

GitHub only accepts the switch from one of its own pages. So when a saved organization is about to open
with the wrong account, a browser redirect rule sends the tab to `github.com/robots.txt` (a small static
file), the extension switches there, and then opens the address you asked for. If that fails, the page
loads normally and the switch happens on the 404 instead.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems [privately](SECURITY.md).

## License

[MIT](LICENSE). Not affiliated with GitHub.
