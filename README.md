# TabBankruptcy

Too many tabs? Save them all as a named session, close them, and bring them back when you need them. For Chrome, Edge, Brave and Firefox. No account, no server, no tracking.

[![CI](https://github.com/SaddexRnx/tabbankruptcy/actions/workflows/ci.yml/badge.svg)](https://github.com/SaddexRnx/tabbankruptcy/actions/workflows/ci.yml)

**[Download for Chrome, Edge, Brave](https://github.com/SaddexRnx/tabbankruptcy/raw/main/public/tab-bankruptcy-chromium.zip)** · **[Download for Firefox](https://github.com/SaddexRnx/tabbankruptcy/raw/main/public/tab-bankruptcy-firefox.zip)** · [Website](https://tabbankruptcy.sdxrnx.xyz)

![Your open tabs as a pile, the saved list, and one session opened](./docs/light.webp)

![Dark theme and Arabic](./docs/dark-arabic.webp)

## Why I made it

I kept dozens of tabs open "for later" and never read them, but closing them felt like losing something. This saves everything first, then gives you a clean window. You can restore the whole session or only the tabs you want.

## What it does

- Saves and closes every tab in one click, with 5 minutes to undo
- Opens a whole session again, or one tab from it
- Search, tags, notes, and up to 20 older versions of each session
- Moves idle tabs to the side panel to free memory
- Finds duplicate, sleeping and idle tabs
- Rules per site: always pin, or never archive
- Scheduled exports and scans
- Optional PIN lock, and optional Google Drive backup with your own Google client ID
- Eight languages: English, Spanish, French, German, Arabic, Chinese, Portuguese, Japanese

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+B` | Open TabBankruptcy |
| `Ctrl+Shift+X` | Save and close all tabs |
| `Ctrl+Shift+L` | Restore the last session |

On a Mac, use `Command` instead of `Ctrl`. You can change them in your browser's extension settings.

## Install

**Chrome, Edge, Brave**

1. Download the zip above and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder.

**Firefox 115 or newer**

1. Download the zip above and unzip it.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and choose `manifest.json`.

Firefox removes temporary add-ons when it restarts. Export your sessions first from the Saved tab.

## Privacy

Everything stays in your browser's storage. The extension sees each tab's title and address, because that is what it saves. It can't read or change any page, and it sends nothing anywhere unless you turn on a backup yourself (Google Drive, or your own server, which the browser asks you to allow).

## Build it yourself

```sh
cd extension
bun install
bun run build:chromium   # output in dist/
bun run build:firefox    # output in dist-firefox/
bun run package          # both, plus the zips in public/
```

The landing page lives in the main folder: `bun install`, then `bun run dev`.

```
extension/   the extension (Manifest V3, React, Vite)
src/         the landing page (TanStack Start)
public/      ready-made zips
```

## License

MIT. Built by [Saddek Renane](https://github.com/SaddexRnx), a developer in Algeria. Questions: [Telegram](https://t.me/Saddex_x).
