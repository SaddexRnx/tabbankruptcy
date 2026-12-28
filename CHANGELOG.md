# Changelog

## 2.0.0 (28 December 2026)

### Fixed

- **Tabs were closed without being saved.** Tabs on the "exclude" list were left out of the session but still closed. They now stay open.
- **Undo was lost.** It lived in the popup, which disappears when tabs change. It now lasts 5 minutes, also after you close and reopen the popup.
- One address the browser refuses to open no longer stops the rest of a session.
- The side panel opens while Auto-Archive is off.
- Browser sync failed silently when there was too much to store. It now says so.
- Changes made in the popup and in the background at the same time could overwrite each other.
- The settings page could switch off the PIN lock without asking for the PIN.
- The icon was a JPEG with white corners.

### Changed

- **No access to websites.** The extension used to ask for every site. It now asks only for your own server's address, and only if you add one.
- New design for the popup, side panel and settings, in light and dark.
- The popup and side panel are fully translated into all eight languages. The settings page is in English.

### New

- Open a single tab from a saved session, and rename sessions.
- Forgotten tabs are counted as soon as the popup opens.
