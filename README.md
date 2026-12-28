<p align="center"><b>English</b> · <a href="README.ar.md">العربية</a> · <a href="README.fr.md">Français</a></p>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" width="112" height="112" alt="TabBankruptcy logo">
</picture>

# TabBankruptcy

<p><b>Save every open tab, close them all, and bring them back when you need them.</b></p>

<p><a href="https://tabbankruptcy.sdxrnx.xyz"><b>Website</b></a> &nbsp;|&nbsp; <a href="https://t.me/Saddex_x">Telegram</a> &nbsp;|&nbsp; <a href="https://sdxrnx.xyz">My other projects</a></p>

</div>

<p align="center">
  <img src="docs/light.webp" width="49%" alt="Open tabs as a pile, the saved list, and one session">
  <img src="docs/dark-arabic.webp" width="49%" alt="Dark theme and Arabic">
</p>

**[Download for Chrome, Edge, Brave](https://github.com/SaddexRnx/tabbankruptcy/raw/main/public/tab-bankruptcy-chromium.zip)** · **[Download for Firefox](https://github.com/SaddexRnx/tabbankruptcy/raw/main/public/tab-bankruptcy-firefox.zip)**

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

MIT.

## Contact

Found a bug, or want to talk about it? Write to me on **[Telegram: @Saddex_x](https://t.me/Saddex_x)**.

Built by [Saddek Renane](https://github.com/SaddexRnx), a developer from Algeria living in Doha.
