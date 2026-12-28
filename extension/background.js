// TabBankruptcy background — Chromium service worker + Firefox background script.
// Shortcuts, scheduled auto-export, storage.sync mirror, cloud push/pull,
// Auto-Archive (idle tabs → side panel) and Ghost Tab checker.

const STORAGE_KEY = "tb_sessions";
const SETTINGS_KEY = "tb_settings";
const AUTO_ARCHIVE_KEY = "tb_auto_archive";
const ACTIVITY_KEY = "tb_activity";
const UNDO_KEY = "tb_undo";
const UNDO_WINDOW_MS = 5 * 60 * 1000;
const ACTIVITY_MAX = 500;
const AUTO_EXPORT_ALARM = "tb_auto_export";
const AUTO_ARCHIVE_ALARM = "tb_auto_archive";
const CLOUD_PUSH_ALARM = "tb_cloud_push";
const GHOST_SCAN_ALARM = "tb_ghost_scan";
const CURRENT_SESSION_VERSION = 2;

const DEFAULT_SETTINGS = {
  namePrefix: "Session", dateFormat: "short",
  confirmBeforeClose: true, skipConfirmOnShortcut: false,
  ignorePinned: true, ignoreChromeInternal: true, ignoreExtensionPages: true,
  excludePatterns: "", theme: "system", language: "en",
  autoExportFrequency: "off", autoExportTime: "03:00", autoExportTimezone: "",
  dedupOnRestore: true, restoreInNewWindow: false,
  syncToStorageSync: false, cloudEndpointUrl: "", cloudEndpointToken: "", cloudAutoPush: false,
  autoArchive: { enabled: false, idleMinutes: 30, keepPinned: true, keepAudible: true, max: 300 },
  autoArchiveExcludeDomains: "", autoArchiveKeepDomains: "",
  skipGhostConfirm: false, ghostIdleMinutes: 60,
  ghostScanFrequency: "off", ghostScanTime: "09:00", ghostScanNotify: true,
};

const parseDomains = (txt) => (txt || "").split(/[\n,]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };
const matchesDomain = (host, list) => host && list.some((d) => host === d || host.endsWith("." + d));


const get = (key, fallback) =>
  new Promise((resolve) => chrome.storage.local.get([key], (r) => resolve(r[key] ?? fallback)));
const set = (key, value) =>
  new Promise((resolve) => chrome.storage.local.set({ [key]: value }, resolve));

const logActivity = async (type, payload = {}) => {
  try {
    const prev = await get(ACTIVITY_KEY, []);
    const entry = { id: crypto.randomUUID(), at: Date.now(), type, ...payload };
    const next = [entry, ...prev].slice(0, ACTIVITY_MAX);
    await set(ACTIVITY_KEY, next);
  } catch {}
};
const getSettings = async () => {
  const s = await get(SETTINGS_KEY, {});
  return { ...DEFAULT_SETTINGS, ...s, autoArchive: { ...DEFAULT_SETTINGS.autoArchive, ...(s.autoArchive || {}) } };
};

const defaultName = (settings) => {
  const d = new Date();
  const prefix = settings.namePrefix?.trim() || "Session";
  if (settings.dateFormat === "iso") return `${prefix}, ${d.toISOString().slice(0, 16).replace("T", " ")}`;
  if (settings.dateFormat === "time")
    return `${prefix}, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  const month = d.toLocaleString("en-US", { month: "short" });
  const hh = d.getHours().toString().padStart(2, "0");
  const mm = d.getMinutes().toString().padStart(2, "0");
  return `${prefix}, ${month} ${d.getDate()}, ${hh}:${mm}`;
};

const isInternalUrl = (u) =>
  !u || /^(chrome|edge|brave|opera|vivaldi|chrome-extension|moz-extension):\/\//.test(u) || /^about:/.test(u);

const shouldIncludeTab = (tab, settings) => {
  if (!tab.url) return false;
  if (settings.ignoreExtensionPages && (tab.url.startsWith("chrome-extension://") || tab.url.startsWith("moz-extension://"))) return false;
  if (settings.ignoreChromeInternal && /^(chrome|edge|brave|opera|vivaldi):\/\/|^about:/.test(tab.url)) return false;
  if (settings.ignorePinned && tab.pinned) return false;
  const patterns = (settings.excludePatterns || "").split("\n").map((s) => s.trim()).filter(Boolean);
  if (patterns.some((p) => tab.url.includes(p))) return false;
  return true;
};

// ---- Sessions ----
// Everything that opens or closes tabs runs here, not in the popup: the popup
// is destroyed as soon as the browser switches to another tab.

// Changes to the session list run one after the other, so none is lost.
let queue = Promise.resolve();
const changeSessions = (fn) => {
  const run = queue.then(async () => {
    const next = await fn(await get(STORAGE_KEY, []));
    if (next) await set(STORAGE_KEY, next);
  });
  queue = run.catch(() => {});
  return run;
};

const armUndo = (state) => set(UNDO_KEY, { ...state, at: Date.now(), expiresAt: Date.now() + UNDO_WINDOW_MS });
const toSaved = (t) => ({ url: t.url, title: t.title || t.url, favIconUrl: t.favIconUrl || "" });
const newSession = (name, tabs, extra = {}) => ({
  id: crypto.randomUUID(), name, createdAt: Date.now(), updatedAt: Date.now(),
  version: CURRENT_SESSION_VERSION, notes: "", tags: [], revisions: [], tabs, ...extra,
});
const isBlankPage = (u) =>
  !u || /^about:(blank|newtab|home)$/.test(u) || /^[a-z]+:\/\/(newtab|new-tab-page|startpage)\/?/.test(u);

// Opens every address it can and returns the new tab ids. One address the
// browser refuses (a file, a settings page) no longer stops the others.
const openUrls = async (urls, newWindow) => {
  const ids = [];
  let windowId;
  let firstBlank;
  if (newWindow && chrome.windows?.create) {
    const win = await chrome.windows.create({});
    windowId = win.id;
    firstBlank = win.tabs?.[0]?.id;
  }
  for (const url of urls) {
    try {
      const tab = await chrome.tabs.create({ url, active: false, ...(windowId ? { windowId } : {}) });
      ids.push(tab.id);
    } catch {}
  }
  if (firstBlank && ids.length) {
    await chrome.tabs.update(ids[0], { active: true }).catch(() => {});
    await chrome.tabs.remove(firstBlank).catch(() => {});
  }
  return ids;
};

const declareBankruptcy = async ({ name = "", windowId, source = "popup" } = {}) => {
  const settings = await getSettings();
  const tabs = await chrome.tabs.query(windowId ? { windowId } : { currentWindow: true });
  const savable = tabs.filter((t) => shouldIncludeTab(t, settings));
  if (!savable.length) return { ok: false, count: 0 };
  const session = newSession(name.trim() || defaultName(settings), savable.map(toSaved));
  await changeSessions((list) => [session, ...list]);
  await logActivity("declare", { name: session.name, tabs: savable.length, source });

  // Close only what was saved, plus empty new-tab pages. Pinned and excluded
  // tabs stay open.
  const closing = new Set(savable.map((t) => t.id));
  tabs.forEach((t) => { if (!t.pinned && isBlankPage(t.url)) closing.add(t.id); });
  let freshTabId;
  if (!tabs.some((t) => !closing.has(t.id) && !t.pinned)) {
    freshTabId = (await chrome.tabs.create(windowId ? { windowId } : {})).id;
  }
  await armUndo({ kind: "declare", sessionId: session.id, freshTabId, windowId: savable[0].windowId, n: savable.length });
  await chrome.tabs.remove([...closing]);
  return { ok: true, count: savable.length, sessionId: session.id };
};

const restoreTabs = async ({ urls = [], name = "", newWindow, source = "popup" }) => {
  const settings = await getSettings();
  let wanted = urls;
  if (settings.dedupOnRestore) {
    const open = new Set((await chrome.tabs.query({})).map((t) => t.url));
    wanted = [...new Set(urls)].filter((u) => !open.has(u));
  }
  if (!wanted.length) return { ok: true, count: 0 };
  const createdIds = await openUrls(wanted, newWindow ?? settings.restoreInNewWindow);
  await logActivity("restore", { name, tabs: createdIds.length, source });
  await armUndo({ kind: "restore", createdIds, n: createdIds.length });
  return { ok: true, count: createdIds.length };
};

const restoreLast = async () => {
  const [last] = (await get(STORAGE_KEY, [])).sort((a, b) => b.createdAt - a.createdAt);
  if (last) await restoreTabs({ urls: last.tabs.map((t) => t.url), name: last.name, source: "shortcut" });
};

const deleteSessions = async (ids) => {
  const gone = [];
  await changeSessions((list) => list.filter((s) => !(ids.includes(s.id) && gone.push(s))));
  if (!gone.length) return { ok: false, count: 0 };
  await logActivity("delete", { name: gone.map((s) => s.name).join(", ") });
  await armUndo({ kind: "delete", sessions: gone, n: gone.length });
  return { ok: true, count: gone.length };
};

const performUndo = async () => {
  const undo = await get(UNDO_KEY, null);
  if (!undo || undo.expiresAt < Date.now()) return { ok: false };
  await set(UNDO_KEY, null); // first, so a double click can't undo twice
  if (undo.kind === "restore") {
    await Promise.all((undo.createdIds || []).map((id) => chrome.tabs.remove(id).catch(() => {})));
  } else if (undo.kind === "delete") {
    await changeSessions((list) => {
      const have = new Set(list.map((s) => s.id));
      return [...undo.sessions.filter((s) => !have.has(s.id)), ...list].sort((a, b) => b.createdAt - a.createdAt);
    });
  } else {
    // "declare" and "ghosts": reopen the tabs, and only then drop the session.
    const session = (await get(STORAGE_KEY, [])).find((s) => s.id === undo.sessionId);
    if (!session) return { ok: false };
    const ids = await openUrls(session.tabs.map((t) => t.url), false);
    if (ids.length === session.tabs.length) await changeSessions((list) => list.filter((s) => s.id !== session.id));
    if (undo.freshTabId && ids.length) {
      const fresh = await chrome.tabs.get(undo.freshTabId).catch(() => null);
      if (fresh && isBlankPage(fresh.url)) {
        await chrome.tabs.update(ids[ids.length - 1], { active: true }).catch(() => {});
        await chrome.tabs.remove(fresh.id).catch(() => {});
      }
    }
  }
  return { ok: true };
};

// ---- Auto export ----
const nextFireMs = (freq, hhmm, tz) => {
  const [H, M] = (hhmm || "03:00").split(":").map(Number);
  const now = new Date();
  if (freq === "hourly") return Date.now() + 60 * 60 * 1000;
  try {
    const zone = tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    });
    const parts = fmt.formatToParts(now).reduce((o, p) => (o[p.type] = p.value, o), {});
    const y = +parts.year, mo = +parts.month, d = +parts.day;
    const h = +parts.hour === 24 ? 0 : +parts.hour;
    const mi = +parts.minute, s = +parts.second;
    const asUTC = Date.UTC(y, mo - 1, d, h, mi, s);
    const offset = asUTC - now.getTime();
    let target = Date.UTC(y, mo - 1, d, H, M, 0) - offset;
    const step = freq === "weekly" ? 7 * 86400e3 : 86400e3;
    while (target <= now.getTime() + 1000) target += step;
    return target;
  } catch { return Date.now() + 24 * 60 * 60 * 1000; }
};

const runAutoExport = async () => {
  const sessions = await get(STORAGE_KEY, []);
  if (!sessions.length) return;
  const payload = { app: "TabBankruptcy", version: 1, exportedAt: new Date().toISOString(), sessions };
  const json = JSON.stringify(payload, null, 2);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  const url = `data:application/json;base64,${b64}`;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  try {
    await chrome.downloads.download({
      url, filename: `tabbankruptcy-auto/tabbankruptcy-${stamp}.json`,
      saveAs: false, conflictAction: "uniquify",
    });
  } catch (e) { console.warn("auto export failed", e); }
};

const rescheduleAutoExport = async () => {
  const s = await getSettings();
  await chrome.alarms.clear(AUTO_EXPORT_ALARM);
  if (!["hourly", "daily", "weekly"].includes(s.autoExportFrequency)) return;
  const when = nextFireMs(s.autoExportFrequency, s.autoExportTime, s.autoExportTimezone);
  chrome.alarms.create(AUTO_EXPORT_ALARM, { when });
};

// ---- Cloud sync ----
const SYNC_LIMIT = 95000; // the browser allows about 100 KB per extension
const mirrorToStorageSync = async (force = false) => {
  const s = await getSettings();
  if ((!s.syncToStorageSync && !force) || !chrome.storage?.sync) return { ok: false };
  const sessions = await get(STORAGE_KEY, []);
  // Icons and older versions are left out: they are what fills the space.
  const json = JSON.stringify(sessions.map((x) => ({
    ...x, revisions: [], tabs: x.tabs.map((t) => ({ url: t.url, title: t.title })),
  })));
  const size = new TextEncoder().encode(JSON.stringify(json)).length;
  if (size > SYNC_LIMIT) {
    const error = `Too large for browser sync (${Math.ceil(size / 1000)} of 95 KB). Use a file export instead.`;
    await set("tb_sync_error", error);
    return { ok: false, error };
  }
  // The limit per item is in bytes, so cut by encoded size.
  const chunks = [];
  let part = "";
  let bytes = 0;
  for (const ch of json) {
    const b = new TextEncoder().encode(JSON.stringify(ch)).length - 2;
    if (bytes + b > 7500) { chunks.push(part); part = ""; bytes = 0; }
    part += ch; bytes += b;
  }
  chunks.push(part);
  const payload = { tb_sync_count: chunks.length, tb_sync_updated: Date.now() };
  chunks.forEach((c, i) => (payload[`tb_sync_${i}`] = c));
  try {
    const all = await chrome.storage.sync.get(null);
    await chrome.storage.sync.set(payload);
    const stale = Object.keys(all).filter((k) => k.startsWith("tb_sync_") && !(k in payload));
    if (stale.length) await chrome.storage.sync.remove(stale);
    await set("tb_sync_error", "");
    return { ok: true, count: sessions.length };
  } catch (e) {
    await set("tb_sync_error", String(e.message || e));
    return { ok: false, error: String(e.message || e) };
  }
};

const restoreFromStorageSync = () =>
  new Promise((resolve) => {
    if (!chrome.storage?.sync) return resolve(null);
    chrome.storage.sync.get(null, (all) => {
      const n = all.tb_sync_count;
      if (!n) return resolve(null);
      let s = "";
      for (let i = 0; i < n; i++) s += all[`tb_sync_${i}`] || "";
      try { resolve(JSON.parse(s)); } catch { resolve(null); }
    });
  });

const cloudPush = async () => {
  const s = await getSettings();
  if (!s.cloudEndpointUrl) throw new Error("No endpoint configured");
  const sessions = await get(STORAGE_KEY, []);
  const headers = { "Content-Type": "application/json" };
  if (s.cloudEndpointToken) headers.Authorization = `Bearer ${s.cloudEndpointToken}`;
  const res = await fetch(s.cloudEndpointUrl, {
    method: "PUT", headers,
    body: JSON.stringify({ app: "TabBankruptcy", version: 1, updatedAt: Date.now(), sessions }),
  });
  if (!res.ok) throw new Error(`Push failed ${res.status}`);
  return { ok: true, count: sessions.length };
};
const cloudPull = async () => {
  const s = await getSettings();
  if (!s.cloudEndpointUrl) throw new Error("No endpoint configured");
  const headers = {};
  if (s.cloudEndpointToken) headers.Authorization = `Bearer ${s.cloudEndpointToken}`;
  const res = await fetch(s.cloudEndpointUrl, { method: "GET", headers });
  if (!res.ok) throw new Error(`Pull failed ${res.status}`);
  const data = await res.json().catch(() => null);
  const incoming = Array.isArray(data) ? data : data?.sessions;
  if (!Array.isArray(incoming)) throw new Error("Bad payload shape");
  return incoming;
};

// ---- Auto-Archive (idle tabs → side panel) ----
// Always available: the archive can be read while Auto-Archive is off.
const enableSidePanel = async () => {
  try { await chrome.sidePanel?.setOptions?.({ enabled: true, path: "sidepanel.html" }); } catch {}
};

const runAutoArchive = async () => {
  const s = await getSettings();
  const cfg = s.autoArchive || {};
  if (!cfg.enabled) return;
  const excludeDomains = parseDomains(s.autoArchiveExcludeDomains);
  const keepDomains = parseDomains(s.autoArchiveKeepDomains);
  const tabs = await new Promise((r) => chrome.tabs.query({}, (t) => r(t || [])));
  const cutoff = Date.now() - Math.max(1, cfg.idleMinutes) * 60 * 1000;

  // Auto-pin tabs matching keepDomains (once), so they never get archived
  for (const t of tabs) {
    const host = hostOf(t.url);
    if (!t.pinned && matchesDomain(host, keepDomains)) {
      try { chrome.tabs.update(t.id, { pinned: true }); } catch {}
    }
  }

  const candidates = tabs.filter((t) => {
    if (!t.url || isInternalUrl(t.url)) return false;
    if (t.active) return false;
    if (cfg.keepPinned && t.pinned) return false;
    if (cfg.keepAudible && t.audible) return false;
    const host = hostOf(t.url);
    if (matchesDomain(host, excludeDomains)) return false;
    if (matchesDomain(host, keepDomains)) return false;
    const last = t.lastAccessed || 0;
    return last > 0 && last < cutoff;
  });
  if (!candidates.length) return;

  const store = await get(AUTO_ARCHIVE_KEY, []);
  const seen = new Set(store.map((i) => i.url));
  const additions = [];
  for (const t of candidates) {
    if (seen.has(t.url)) continue;
    additions.push({
      id: crypto.randomUUID(),
      url: t.url,
      title: t.title || t.url,
      favIconUrl: t.favIconUrl || "",
      archivedAt: Date.now(),
    });
    seen.add(t.url);
  }
  let next = [...additions, ...store];
  if (cfg.max && next.length > cfg.max) next = next.slice(0, cfg.max);
  await set(AUTO_ARCHIVE_KEY, next);
  await logActivity("archive", { tabs: candidates.length });
  await chrome.tabs.remove(candidates.map((t) => t.id).filter(Boolean));
};

const rescheduleAutoArchive = async () => {
  const s = await getSettings();
  await chrome.alarms.clear(AUTO_ARCHIVE_ALARM);
  await enableSidePanel();
  if (!s.autoArchive?.enabled) return;
  chrome.alarms.create(AUTO_ARCHIVE_ALARM, {
    delayInMinutes: 1,
    periodInMinutes: Math.max(1, Math.min(30, Math.floor((s.autoArchive.idleMinutes || 30) / 3) || 5)),
  });
};

// ---- Scheduled Ghost Scan ----
const notifyGhostSummary = (count) => {
  try {
    if (!chrome.notifications?.create) return;
    chrome.notifications.create(`tb-ghost-${Date.now()}`, {
      type: "basic",
      iconUrl: "icons/128.png",
      title: "TabBankruptcy",
      message: count === 0
        ? "No forgotten tabs."
        : `${count} forgotten tab${count === 1 ? "" : "s"}. Open TabBankruptcy to review.`,
      priority: 0,
    });
  } catch {}
};

const runScheduledGhostScan = async () => {
  const s = await getSettings();
  const items = await scanGhosts();
  await set("tb_last_ghost_scan", { at: Date.now(), count: items.length });
  if (s.ghostScanNotify) notifyGhostSummary(items.length);
};

const rescheduleGhostScan = async () => {
  const s = await getSettings();
  await chrome.alarms.clear(GHOST_SCAN_ALARM);
  if (!["daily", "weekly"].includes(s.ghostScanFrequency)) return;
  const when = nextFireMs(s.ghostScanFrequency, s.ghostScanTime, s.autoExportTimezone);
  chrome.alarms.create(GHOST_SCAN_ALARM, { when });
};


// ---- Ghost tab checker ----
// Uses tab metadata only (no CPU/RAM APIs — those need `processes` perm on Chrome Dev channel).
// Heuristic:
//   - `discarded: true` → suspended by browser, likely stale ghost
//   - `lastAccessed` older than ghostIdleMinutes → forgotten
//   - Same URL open more than once → duplicate ghost
const scanGhosts = async () => {
  const s = await getSettings();
  const idle = Math.max(5, s.ghostIdleMinutes || 60) * 60 * 1000;
  const tabs = await new Promise((r) => chrome.tabs.query({}, (t) => r(t || [])));
  const byUrl = new Map();
  for (const t of tabs) {
    if (!t.url) continue;
    if (!byUrl.has(t.url)) byUrl.set(t.url, []);
    byUrl.get(t.url).push(t);
  }
  const now = Date.now();
  const items = [];
  for (const t of tabs) {
    if (!t.url || isInternalUrl(t.url) || t.active || t.pinned || t.audible) continue;
    const reasons = [];
    if (t.discarded) reasons.push("suspended");
    if (t.lastAccessed && now - t.lastAccessed > idle) reasons.push("idle");
    const dupes = byUrl.get(t.url) || [];
    if (dupes.length > 1 && dupes[0].id !== t.id) reasons.push("duplicate");
    if (!reasons.length) continue;
    items.push({
      id: t.id, url: t.url, title: t.title || t.url, favIconUrl: t.favIconUrl || "",
      lastAccessed: t.lastAccessed || 0, discarded: !!t.discarded, reasons,
    });
  }
  return items;
};

const nukeGhosts = async (ids) => {
  const open = new Map((await chrome.tabs.query({})).map((t) => [t.id, t]));
  const closing = (ids || []).map((id) => open.get(id)).filter((t) => t?.url);
  if (!closing.length) return { ok: true, count: 0 };
  const when = new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const session = newSession(`Forgotten tabs, ${when}`, closing.map(toSaved), { tags: ["forgotten"] });
  await changeSessions((list) => [session, ...list]);
  await logActivity("ghosts", { tabs: closing.length });
  await armUndo({ kind: "ghosts", sessionId: session.id, n: closing.length });
  await chrome.tabs.remove(closing.map((t) => t.id));
  return { ok: true, count: closing.length };
};

// ---- Lifecycle ----
chrome.runtime.onInstalled.addListener(async (details) => {
  rescheduleAutoExport();
  rescheduleAutoArchive();
  rescheduleGhostScan();
  if (details.reason === "install") {
    const recovered = await restoreFromStorageSync();
    if (Array.isArray(recovered) && recovered.length) {
      const existing = await get(STORAGE_KEY, []);
      if (!existing.length) await set(STORAGE_KEY, recovered);
    }
  }
});
chrome.runtime.onStartup?.addListener?.(() => { rescheduleAutoExport(); rescheduleAutoArchive(); rescheduleGhostScan(); });

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === AUTO_EXPORT_ALARM) { await runAutoExport(); rescheduleAutoExport(); }
  else if (a.name === AUTO_ARCHIVE_ALARM) { await runAutoArchive(); }
  else if (a.name === CLOUD_PUSH_ALARM) { cloudPush().catch(() => {}); }
  else if (a.name === GHOST_SCAN_ALARM) { await runScheduledGhostScan(); rescheduleGhostScan(); }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[SETTINGS_KEY]) {
    const prev = changes[SETTINGS_KEY].oldValue || {};
    const next = changes[SETTINGS_KEY].newValue || {};
    if (prev.autoExportFrequency !== next.autoExportFrequency ||
        prev.autoExportTime !== next.autoExportTime ||
        prev.autoExportTimezone !== next.autoExportTimezone) rescheduleAutoExport();
    const prevAA = JSON.stringify(prev.autoArchive || {});
    const nextAA = JSON.stringify(next.autoArchive || {});
    if (prevAA !== nextAA) rescheduleAutoArchive();
    if (prev.ghostScanFrequency !== next.ghostScanFrequency ||
        prev.ghostScanTime !== next.ghostScanTime) rescheduleGhostScan();
  }
  if (changes[STORAGE_KEY]) {
    mirrorToStorageSync();
    getSettings().then((s) => { if (s.cloudAutoPush && s.cloudEndpointUrl) cloudPush().catch(() => {}); });
  }
});


chrome.commands.onCommand.addListener(async (command) => {
  if (command === "declare_bankruptcy") {
    const s = await getSettings();
    if (s.confirmBeforeClose && !s.skipConfirmOnShortcut) { chrome.action.openPopup?.().catch(() => {}); return; }
    declareBankruptcy({ source: "shortcut" });
  } else if (command === "restore_last") { restoreLast(); }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handle = async () => {
    if (msg?.type === "DECLARE_BANKRUPTCY") return await declareBankruptcy(msg);
    if (msg?.type === "RESTORE_TABS") return await restoreTabs(msg);
    if (msg?.type === "DELETE_SESSIONS") return await deleteSessions(msg.ids || []);
    if (msg?.type === "UNDO") return await performUndo();
    if (msg?.type === "RESTORE_LAST") return (await restoreLast(), { ok: true });
    if (msg?.type === "RUN_AUTO_EXPORT") return (await runAutoExport(), { ok: true });
    if (msg?.type === "CLOUD_PUSH") return await cloudPush();
    if (msg?.type === "CLOUD_PULL") return { sessions: await cloudPull() };
    if (msg?.type === "SYNC_MIRROR") return await mirrorToStorageSync(true);
    if (msg?.type === "SYNC_RESTORE") return { sessions: await restoreFromStorageSync() };
    if (msg?.type === "GHOST_SCAN") return { items: await scanGhosts() };
    if (msg?.type === "GHOST_SCAN_NOW") return (await runScheduledGhostScan(), { ok: true });
    if (msg?.type === "NUKE_GHOSTS") return await nukeGhosts(msg.ids || []);

    if (msg?.type === "AUTO_ARCHIVE_NOW") return (await runAutoArchive(), { ok: true });
    if (msg?.type === "LOG_ACTIVITY") return (await logActivity(msg.eventType, msg.payload || {}), { ok: true });
    if (msg?.type === "DRIVE_BACKUP") return await driveBackup();
    if (msg?.type === "DRIVE_RESTORE") return await driveRestore();
    if (msg?.type === "DRIVE_SIGN_OUT") return (await driveSignOut(), { ok: true });
    return null;
  };
  handle().then((r) => sendResponse(r ?? { ok: false })).catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
  return true;
});

// ---- Google Drive backup/restore (appDataFolder) ----
// Uses chrome.identity.launchWebAuthFlow with a user-supplied OAuth Web Client ID.
// Redirect URL must be added to that OAuth client:
//   chrome.identity.getRedirectURL()  →  https://<ext-id>.chromiumapp.org/
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const DRIVE_BACKUP_NAME = "tabbankruptcy-backup.json";

const driveAuth = async (interactive = true) => {
  const s = await getSettings();
  const clientId = (s.driveClientId || "").trim();
  if (!clientId) return { ok: false, error: "Missing Google OAuth Client ID. Set it in Settings → Google Drive." };
  if (!chrome.identity?.launchWebAuthFlow) return { ok: false, error: "Identity API not available in this browser." };
  const redirectUri = chrome.identity.getRedirectURL();
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "token",
    redirect_uri: redirectUri,
    scope: DRIVE_SCOPE,
    prompt: "consent",
    include_granted_scopes: "true",
  });
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  return new Promise((resolve) => {
    try {
      chrome.identity.launchWebAuthFlow({ url, interactive }, (redirect) => {
        if (chrome.runtime.lastError || !redirect) {
          return resolve({ ok: false, error: chrome.runtime.lastError?.message || "Sign-in cancelled." });
        }
        const hash = redirect.split("#")[1] || "";
        const p = new URLSearchParams(hash);
        const token = p.get("access_token");
        if (!token) return resolve({ ok: false, error: "No access token returned." });
        resolve({ ok: true, token });
      });
    } catch (e) { resolve({ ok: false, error: String(e.message || e) }); }
  });
};

const driveSignOut = async () => {
  // No cached token to revoke since we do implicit flow per-op; nothing to do.
  return { ok: true };
};

const driveFindBackup = async (token) => {
  const q = encodeURIComponent(`name = '${DRIVE_BACKUP_NAME}' and trashed = false`);
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new Error(`Drive list failed: ${r.status}`);
  const j = await r.json();
  return (j.files || [])[0] || null;
};

const driveBackup = async () => {
  const auth = await driveAuth(true);
  if (!auth.ok) return auth;
  try {
    const sessions = await get(STORAGE_KEY, []);
    const activity = await get(ACTIVITY_KEY, []);
    const payload = { app: "TabBankruptcy", version: 1, exportedAt: new Date().toISOString(), sessions, activity };
    const body = JSON.stringify(payload);
    const existing = await driveFindBackup(auth.token);
    const boundary = "-------tb" + crypto.randomUUID();
    const meta = existing
      ? { name: DRIVE_BACKUP_NAME }
      : { name: DRIVE_BACKUP_NAME, parents: ["appDataFolder"] };
    const multipart =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify(meta) +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
      body +
      `\r\n--${boundary}--`;
    const url = existing
      ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart`
      : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;
    const r = await fetch(url, {
      method: existing ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${auth.token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipart,
    });
    if (!r.ok) return { ok: false, error: `Upload failed: ${r.status} ${await r.text()}` };
    await logActivity("drive_backup", { count: sessions.length });
    return { ok: true, count: sessions.length };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
};

const driveRestore = async () => {
  const auth = await driveAuth(true);
  if (!auth.ok) return auth;
  try {
    const existing = await driveFindBackup(auth.token);
    if (!existing) return { ok: false, error: "No backup found on Google Drive." };
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${existing.id}?alt=media`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (!r.ok) return { ok: false, error: `Download failed: ${r.status}` };
    const data = await r.json();
    const incoming = Array.isArray(data) ? data : data.sessions;
    if (!Array.isArray(incoming)) return { ok: false, error: "Backup shape unrecognized." };
    await logActivity("drive_restore", { count: incoming.length });
    return { ok: true, sessions: incoming, activity: Array.isArray(data.activity) ? data.activity : [] };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
};
