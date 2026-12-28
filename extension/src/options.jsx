import React, { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { STORAGE_KEY, SYNC_ERROR_KEY, getItem, hashPin, pushRevision, setItem, upgradeSession } from "./storage.js";
import { LANGUAGES } from "./i18n.js";
import { Locked, Switch, send, usePage, useStored } from "./ui.jsx";
import "./index.css";

const ZONES = Intl.supportedValuesOf?.("timeZone") || ["UTC"];
const firefox = navigator.userAgent.includes("Firefox");

function Row({ title, note, children, wide, keep }) {
  return (
    <div className={`set ${wide ? "wide" : ""} ${keep ? "keep" : ""}`}>
      <div><b>{title}</b>{note && <p className="quiet">{note}</p>}</div>
      {children && <div>{children}</div>}
    </div>
  );
}

/** Text is kept locally and saved when you leave the box. */
function Text({ value, onSave, area, ...rest }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const Tag = area ? "textarea" : "input";
  return <Tag className="field" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onSave(draft)}
    onKeyDown={(e) => !area && e.key === "Enter" && e.currentTarget.blur()} {...rest} />;
}
function Minutes({ value, min, max, onSave, label, unit = "minutes" }) {
  return (
    <span className="unit">
      <Text type="number" inputMode="numeric" className="field short" min={min} max={max} aria-label={label} value={String(value)}
        onSave={(x) => onSave(Math.max(min, Math.min(max, Number(x) || min)))} /><span className="quiet">{unit}</span>
    </span>
  );
}

const merge = async (incoming, reason) => {
  const map = new Map((await getItem(STORAGE_KEY, [])).map((s) => [s.id, upgradeSession(s)]));
  for (const raw of incoming) {
    const s = upgradeSession(raw);
    const old = map.get(s.id);
    if (!old) map.set(s.id, s);
    // The newer one wins and the other stays in "Older versions".
    else if (s.updatedAt > old.updatedAt) map.set(s.id, { ...s, revisions: pushRevision(old, reason).revisions });
  }
  await setItem(STORAGE_KEY, [...map.values()].sort((a, b) => b.createdAt - a.createdAt));
};

function Options() {
  const { settings: s, t, change } = usePage();
  const syncError = useStored(SYNC_ERROR_KEY, "");
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState(["", ""]);
  const timer = useRef(null);
  if (!s) return null;
  const say = (text) => { setNote(text); clearTimeout(timer.current); timer.current = setTimeout(() => setNote(null), 4000); };
  const set = (patch) => { change(patch); say("Saved"); };
  const archive = (patch) => set({ autoArchive: { ...s.autoArchive, ...patch } });
  const run = async (msg, done, before) => {
    if (before && !(await before())) return say("Without access to that address, nothing can be sent.");
    setBusy(true);
    const r = await send(msg);
    if (r.sessions) await merge(r.sessions, "backup");
    setBusy(false);
    say(r.error || (r.ok === false || (!r.ok && !r.sessions) ? "That didn't work. Nothing was changed." : done(r)));
  };
  // Asked only here, for the one address you typed in.
  const allowServer = () => {
    try { return chrome.permissions.request({ origins: [`${new URL(s.cloudEndpointUrl).origin}/*`] }); } catch { return Promise.resolve(false); }
  };
  const server = s.cloudEndpointUrl.startsWith("https://");
  const when = (key, value) => (
    <select className="field" aria-label={key} value={value} onChange={(e) => set({ [key]: e.target.value })}>
      <option value="off">Off</option>{key === "autoExportFrequency" && <option value="hourly">Every hour</option>}
      <option value="daily">Every day</option><option value="weekly">Every week</option>
    </select>
  );
  const savePin = async () => {
    if (pin[0].length < 4) return say("Use at least 4 characters.");
    if (pin[0] !== pin[1]) return say("The two PINs are different.");
    const { hash, salt } = await hashPin(pin[0], "");
    await change({ pinHash: hash, pinSalt: salt, pinEnabled: true });
    sessionStorage.setItem("tb_unlocked", "1"); setPin(["", ""]); say("PIN lock is on");
  };
  const redirect = chrome.identity?.getRedirectURL?.() || "";
  const parts = [["look", "Look"], ["closing", "Closing tabs"], ["opening", "Opening again"], ["archive", "Auto-archive"], ["forgotten", "Forgotten tabs"], ["backup", "Backups"], ["lock", "PIN lock"]];
  return (
    <Locked settings={s} t={t}>
      <div className="opt">
        <header><img src="icons/128.png" width="56" height="56" alt="" /><h1>{t("settings")}</h1></header>
        <nav aria-label={t("settings")}>{parts.map(([id, name]) => <a key={id} href={`#${id}`}>{name}</a>)}</nav>
        <div>
          <section id="look"><h2>Look</h2>
            <Row title={t("lang")}><select className="field" aria-label={t("lang")} value={s.language} onChange={(e) => set({ language: e.target.value })}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></Row>
            <Row title="Theme"><select className="field" aria-label="Theme" value={s.theme} onChange={(e) => set({ theme: e.target.value })}><option value="system">Same as my computer</option><option value="light">Light</option><option value="dark">Dark</option></select></Row>
            <Row title="Keyboard shortcuts" note={firefox ? "Open about:addons, press the gear, then Manage Extension Shortcuts." : "Save and close is Ctrl+Shift+X. Open the last session is Ctrl+Shift+L."}>{!firefox && <button className="btn" onClick={() => chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}>Change</button>}</Row>
          </section>
          <section id="closing"><h2>Closing tabs</h2>
            <Row keep title="Ask for a name first"><Switch label="Ask for a name first" on={s.confirmBeforeClose} onChange={(v) => set({ confirmBeforeClose: v })} /></Row>
            {s.confirmBeforeClose && <Row keep title="Don't ask when I use the shortcut"><Switch label="Don't ask when I use the shortcut" on={s.skipConfirmOnShortcut} onChange={(v) => set({ skipConfirmOnShortcut: v })} /></Row>}
            <Row keep title="Leave pinned tabs open"><Switch label="Leave pinned tabs open" on={s.ignorePinned} onChange={(v) => set({ ignorePinned: v })} /></Row>
            <Row keep title="Leave browser pages open" note="Settings, extensions and other pages the browser makes itself."><Switch label="Leave browser pages open" on={s.ignoreChromeInternal} onChange={(v) => set({ ignoreChromeInternal: v })} /></Row>
            <Row wide title="Never close addresses with these words" note="One per line. These tabs stay open and aren't saved."><Text area rows={3} aria-label="Never close" placeholder={"mail.google.com\nlocalhost"} value={s.excludePatterns} onSave={(v) => set({ excludePatterns: v })} /></Row>
            <Row title="Automatic names start with"><Text aria-label="Name" value={s.namePrefix} onSave={(v) => set({ namePrefix: v })} /></Row>
            <Row title="Date in the name"><select className="field" aria-label="Date in the name" value={s.dateFormat} onChange={(e) => set({ dateFormat: e.target.value })}><option value="short">Jul 24, 14:32</option><option value="iso">2026-07-24 14:32</option><option value="time">14:32</option></select></Row>
          </section>
          <section id="opening"><h2>Opening again</h2>
            <Row keep title="Skip tabs that are already open"><Switch label="Skip tabs that are already open" on={s.dedupOnRestore} onChange={(v) => set({ dedupOnRestore: v })} /></Row>
            <Row keep title="Use a new window"><Switch label="Use a new window" on={s.restoreInNewWindow} onChange={(v) => set({ restoreInNewWindow: v })} /></Row>
          </section>
          <section id="archive"><h2>Auto-archive</h2>
            <Row keep title="File idle tabs away" note="They close, and wait for you in the side panel."><Switch label="File idle tabs away" on={s.autoArchive.enabled} onChange={(v) => archive({ enabled: v })} /></Row>
            <Row title="After"><Minutes label="Idle minutes" min={5} max={720} value={s.autoArchive.idleMinutes} onSave={(v) => archive({ idleMinutes: v })} /></Row>
            <Row keep title="Leave pinned tabs alone"><Switch label="Leave pinned tabs alone" on={s.autoArchive.keepPinned} onChange={(v) => archive({ keepPinned: v })} /></Row>
            <Row keep title="Leave tabs that play sound alone"><Switch label="Leave tabs that play sound alone" on={s.autoArchive.keepAudible} onChange={(v) => archive({ keepAudible: v })} /></Row>
            <Row title="Keep at most" note="When it's full, the oldest ones are deleted."><Minutes label="Most archived tabs" unit="tabs" min={20} max={5000} value={s.autoArchive.max} onSave={(v) => archive({ max: v })} /></Row>
            <Row wide title="Never archive these sites" note="One per line."><Text area rows={3} aria-label="Never archive" placeholder={"gmail.com\nnotion.so"} value={s.autoArchiveExcludeDomains} onSave={(v) => set({ autoArchiveExcludeDomains: v })} /></Row>
            <Row wide title="Always pin these sites" note="One per line. They are pinned for you and never archived."><Text area rows={3} aria-label="Always pin" placeholder="calendar.google.com" value={s.autoArchiveKeepDomains} onSave={(v) => set({ autoArchiveKeepDomains: v })} /></Row>
          </section>
          <section id="forgotten"><h2>Forgotten tabs</h2>
            <Row title="A tab is forgotten after"><Minutes label="Forgotten after" min={5} max={1440} value={s.ghostIdleMinutes} onSave={(v) => set({ ghostIdleMinutes: v })} /></Row>
            <Row title="Look for them by itself">{when("ghostScanFrequency", s.ghostScanFrequency)}</Row>
            {s.ghostScanFrequency !== "off" && <><Row title="At"><input type="time" className="field" aria-label="Scan time" value={s.ghostScanTime} onChange={(e) => set({ ghostScanTime: e.target.value })} /></Row>
              <Row keep title="Tell me how many it found"><Switch label="Tell me how many it found" on={s.ghostScanNotify} onChange={(v) => set({ ghostScanNotify: v })} /></Row></>}
          </section>
          <section id="backup"><h2>Backups</h2>
            <Row title="Save a file by itself" note="Goes to Downloads/tabbankruptcy-auto while the browser is open.">{when("autoExportFrequency", s.autoExportFrequency)}</Row>
            {["daily", "weekly"].includes(s.autoExportFrequency) && <><Row title="At"><input type="time" className="field" aria-label="Export time" value={s.autoExportTime} onChange={(e) => set({ autoExportTime: e.target.value })} /></Row>
              <Row title="Time zone"><select className="field" aria-label="Time zone" value={s.autoExportTimezone} onChange={(e) => set({ autoExportTimezone: e.target.value })}><option value="">Same as my computer</option>{ZONES.map((z) => <option key={z}>{z}</option>)}</select></Row></>}
            <Row keep title="Copy to browser sync" note={syncError || "Comes back after a reinstall on the same browser account. Room for about 95 KB."}><Switch label="Copy to browser sync" on={s.syncToStorageSync} onChange={async (v) => { await change({ syncToStorageSync: v }); if (v) run({ type: "SYNC_MIRROR" }, () => "Copied to browser sync"); }} /></Row>
            <Row wide title=""><div className="btns"><button className="btn soft" disabled={busy} onClick={() => run({ type: "SYNC_MIRROR" }, () => "Copied to browser sync")}>Copy now</button><button className="btn soft" disabled={busy} onClick={() => run({ type: "SYNC_RESTORE" }, (r) => `${r.sessions.length} sessions brought back`)}>Bring back</button></div></Row>
            <Row wide title="Google Drive" note={<>Uses a hidden folder in your own Drive. You need your own Google OAuth web client ID, with this redirect address: <code>{redirect}</code></>}>
              <Text aria-label="Google client ID" placeholder="xxxx.apps.googleusercontent.com" value={s.driveClientId} onSave={(v) => set({ driveClientId: v.trim() })} />
              <div className="btns" style={{ marginTop: 10 }}><button className="btn soft" disabled={busy || !s.driveClientId} onClick={() => run({ type: "DRIVE_BACKUP" }, (r) => `${r.count} sessions backed up`)}>Back up now</button><button className="btn soft" disabled={busy || !s.driveClientId} onClick={() => run({ type: "DRIVE_RESTORE" }, (r) => `${r.sessions.length} sessions brought back`)}>Bring back</button></div></Row>
            <Row wide title="Your own server" note="An https address that accepts PUT and GET with JSON. The browser asks you to allow that one address.">
              <Text type="url" aria-label="Server address" placeholder="https://example.com/tabs" value={s.cloudEndpointUrl} onSave={(v) => set({ cloudEndpointUrl: v.trim() })} />
              <div style={{ height: 8 }} /><Text type="password" aria-label="Access token (optional)" placeholder="Access token (optional)" value={s.cloudEndpointToken} onSave={(v) => set({ cloudEndpointToken: v })} />
              <div className="btns" style={{ marginTop: 10 }}><button className="btn soft" disabled={busy || !server} onClick={() => run({ type: "CLOUD_PUSH" }, (r) => `${r.count} sessions sent`, allowServer)}>Send now</button><button className="btn soft" disabled={busy || !server} onClick={() => run({ type: "CLOUD_PULL" }, (r) => `${r.sessions.length} sessions received`, allowServer)}>Get now</button></div></Row>
            {server && <Row keep title="Send to my server after every change"><Switch label="Send after every change" on={s.cloudAutoPush} onChange={async (v) => { if (!v || (await allowServer())) set({ cloudAutoPush: v }); }} /></Row>}
          </section>
          <section id="lock"><h2>PIN lock</h2>
            <Row wide title={s.pinEnabled && s.pinHash ? "The PIN is on" : "Ask for a PIN"} note="Keeps people who borrow your computer out of your saved tabs. The list itself isn't encrypted. If you forget the PIN, only reinstalling removes it, and your sessions go with it.">
              <div className="btns">{["New PIN", "Same PIN again"].map((label, i) => <input key={label} className="field" style={{ width: 190 }} type="password" inputMode="numeric" placeholder={label} aria-label={label} value={pin[i]} onChange={(e) => setPin(i ? [pin[0], e.target.value] : [e.target.value, pin[1]])} />)}
                <button className="btn" onClick={savePin}>{s.pinEnabled && s.pinHash ? "Change" : "Turn on"}</button>
                {s.pinEnabled && s.pinHash && <button className="btn soft" onClick={() => set({ pinEnabled: false, pinHash: "", pinSalt: "" })}>Turn off</button>}</div></Row>
          </section>
        </div>
      </div>
      {note && <div className="said" role="status">{note}</div>}
    </Locked>
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(<Options />);
