import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { PanelRight, Settings, X } from "lucide-react";
import {
  ACTIVITY_KEY, STORAGE_KEY, getItem, pushRevision, queryTabs, setItem, shouldIncludeTab, upgradeSession,
} from "./storage.js";
import {
  DeleteButton, Fav, IconButton, Locked, Switch, UndoBar, byDay, clock, saveFile, send, usePage, useStored,
} from "./ui.jsx";
import "./index.css";

const PILE = 9;
/** The same tab always leans the same way. */
const lean = (text, i) => {
  let h = i * 7;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { "--i": i, "--x": `${(h % 13) - 6 - i * 0.8}px`, "--r": `${(((h >> 4) % 9) - 4) * (0.35 + i * 0.11)}deg` };
};

function Pile({ tabs, sweeping }) {
  const shown = tabs.slice(-PILE);
  return (
    <div className={`pile ${sweeping ? "sweep" : ""}`} aria-hidden="true" dir="ltr">
      {shown.map((tab, i) => (
        <div key={tab.id} className="slab" style={lean(tab.url, i)}>
          <Fav tab={tab} /><span className="cut">{tab.title || tab.url}</span>
        </div>
      ))}
    </div>
  );
}

function Now({ settings, change, t }) {
  const [tabs, setTabs] = useState(null);
  const [ghosts, setGhosts] = useState([]);
  const [reviewing, setReviewing] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [sweeping, setSweeping] = useState(false);

  const load = useCallback(async () => {
    setTabs(await queryTabs());
    setGhosts((await send({ type: "GHOST_SCAN" })).items || []);
  }, []);
  useEffect(() => {
    load();
    let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 200); };
    const events = [chrome.tabs.onCreated, chrome.tabs.onRemoved, chrome.tabs.onUpdated];
    events.forEach((e) => e.addListener(later));
    return () => { clearTimeout(timer); events.forEach((e) => e.removeListener(later)); };
  }, [load]);
  if (!tabs) return null;

  const mine = tabs.filter((tab) => shouldIncludeTab(tab, settings));
  const blank = (u) => !u || /^about:(blank|newtab|home)$|:\/\/(newtab|new-tab-page|startpage)\/?/.test(u);
  const staying = tabs.filter((tab) => !mine.includes(tab) && (tab.pinned || !blank(tab.url))).length;
  const file = async (e) => {
    e?.preventDefault();
    if (settings.confirmBeforeClose && !naming) return setNaming(true);
    setNaming(false); setSweeping(true);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!calm) await new Promise((r) => setTimeout(r, 640));
    await send({ type: "DECLARE_BANKRUPTCY", name, windowId: tabs[0]?.windowId });
    setName(""); setSweeping(false); load();
  };

  if (reviewing) {
    return <Ghosts ghosts={ghosts} t={t} onClose={() => setReviewing(false)} onDone={() => { setReviewing(false); load(); }} />;
  }
  const idle = settings.autoArchive.idleMinutes;
  return (
    <div className="now">
      <div className="hero">
        {mine.length ? (
          <>
            <div className={`count num ${mine.length > 99 ? "long" : ""}`}>{sweeping ? 0 : mine.length}</div>
            <p className="label">{t("openHere")}</p>
            {staying > 0 && <p className="stay quiet">{t("stay", { n: staying })}</p>}
            <Pile tabs={mine} sweeping={sweeping} />
          </>
        ) : (
          <>
            <p className="clear">{t("allClear")}</p>
            <p className="label" style={{ maxWidth: "none" }}>{t("nothing")}</p>
          </>
        )}
      </div>
      <form className="act" onSubmit={file}>
        {naming && (
          <input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setNaming(false); } }}
            placeholder={t("nameIt")} aria-label={t("nameIt")} />
        )}
        <button className="red" disabled={!mine.length || sweeping}>{t("saveClose", { n: mine.length })}</button>
      </form>
      <div className="rows">
        <div className="rowline">
          <div><b>{t("forgotten")}</b><p className="quiet">{ghosts.length ? t("forgottenSub", { n: ghosts.length }) : t("noForgotten")}</p></div>
          {ghosts.length > 0 && <button className="btn" onClick={() => setReviewing(true)}>{t("review")}</button>}
        </div>
        <div className="rowline">
          <div><b>{t("archive")}</b><p className="quiet">{settings.autoArchive.enabled ? t("archiveOn", { n: idle }) : t("archiveOff")}</p></div>
          <Switch on={settings.autoArchive.enabled} label={t("archive")}
            onChange={(enabled) => change({ autoArchive: { ...settings.autoArchive, enabled } })} />
        </div>
      </div>
    </div>
  );
}

function Ghosts({ ghosts, t, onClose, onDone }) {
  const [off, setOff] = useState(() => new Set());
  const chosen = ghosts.filter((g) => !off.has(g.id));
  const flip = (id) => setOff((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  return (
    <div className="now">
      <h2 className="clear" style={{ fontSize: 34 }}>{t("forgotten")}</h2>
      <ul style={{ margin: "14px 0" }}>
        {ghosts.map((g) => (
          <li key={g.id}>
            <label style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 46, cursor: "pointer" }}>
              <input type="checkbox" className="pick" checked={!off.has(g.id)} onChange={() => flip(g.id)} />
              <Fav tab={g} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="cut" style={{ display: "block", fontWeight: 600 }}>{g.title}</span>
                <span className="quiet" style={{ fontSize: 13 }}>{g.reasons.map((r) => t(`r_${r}`)).join(", ")}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="act" style={{ marginTop: "auto", position: "sticky", bottom: 0, background: "var(--bg)", paddingTop: 8 }}>
        <button className="red" disabled={!chosen.length}
          onClick={async () => { await send({ type: "NUKE_GHOSTS", ids: chosen.map((g) => g.id) }); onDone(); }}>
          {t("closeThese", { n: chosen.length })}
        </button>
        <button className="btn soft" onClick={onClose}>{t("cancel")}</button>
      </div>
    </div>
  );
}

/** Reads the list again before changing it, so nothing saved meanwhile is lost. */
const changeSessions = async (fn) => setItem(STORAGE_KEY, fn((await getItem(STORAGE_KEY, [])).map(upgradeSession)));
const editSession = (id, patch) =>
  changeSessions((list) => list.map((s) => (s.id === id ? { ...pushRevision(s, "edit"), ...patch, updatedAt: Date.now() } : s)));

function Saved({ sessions, lang, t, say }) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState(null);
  const [picked, setPicked] = useState(null); // null: not selecting
  const [open, setOpen] = useState(null);
  const input = useRef(null);

  const tags = useMemo(() => [...new Set(sessions.flatMap((s) => s.tags))].sort(), [sessions]);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => (!tag || s.tags.includes(tag)) &&
      (!q || [s.name, s.notes, ...s.tags, ...s.tabs.flatMap((x) => [x.title, x.url])].some((x) => x?.toLowerCase().includes(q))));
  }, [sessions, query, tag]);

  const load = async (file) => {
    try {
      const data = JSON.parse(await file.text());
      const list = (Array.isArray(data) ? data : data.sessions).filter((s) => Array.isArray(s?.tabs)).map(upgradeSession);
      await changeSessions((have) => {
        const map = new Map(have.map((s) => [s.id, s]));
        for (const s of list) {
          const old = map.get(s.id);
          map.set(s.id, old ? { ...s, revisions: [...pushRevision(old, "import").revisions, ...s.revisions].slice(0, 20) } : s);
        }
        return [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
      });
      say(t("importedN", { n: list.length }));
    } catch { say(t("importBad")); }
  };
  const openTabs = async (urls, name, newWindow) => {
    const r = await send({ type: "RESTORE_TABS", urls, name, newWindow });
    if (r.ok && !r.count) say(t("alreadyOpen"));
  };
  const chosen = picked ? sessions.filter((s) => picked.has(s.id)) : [];
  const flip = (id) => setPicked((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });

  return (
    <>
      <div className="tools">
        {sessions.length > 0 && (
          <input className="field" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
        )}
        {tags.length > 0 && (
          <div className="line">
            {tags.map((x) => <button key={x} className="tag" aria-pressed={tag === x} onClick={() => setTag(tag === x ? null : x)}>{x}</button>)}
          </div>
        )}
        <div className="line">
          {picked ? (
            <>
              <button className="btn" disabled={!chosen.length} onClick={() => { openTabs(chosen.flatMap((s) => s.tabs.map((x) => x.url)), chosen.map((s) => s.name).join(", ")); setPicked(null); }}>
                {t("openN", { n: chosen.reduce((n, s) => n + s.tabs.length, 0) })}
              </button>
              {chosen.length > 0 && <DeleteButton t={t} onDelete={() => { send({ type: "DELETE_SESSIONS", ids: [...picked] }); setPicked(null); }} />}
              <button className="link" onClick={() => setPicked(new Set(found.map((s) => s.id)))}>{t("selectAll")}</button>
              <button className="link" onClick={() => setPicked(null)}>{t("cancel")}</button>
            </>
          ) : (
            <>
              {sessions.length > 1 && <button className="btn soft" onClick={() => setPicked(new Set())}>{t("select")}</button>}
              {sessions.length > 0 && (
                <button className="btn soft" onClick={() => { saveFile("tabbankruptcy", { app: "TabBankruptcy", version: 1, exportedAt: new Date().toISOString(), sessions }); say(t("exported", { n: sessions.length })); }}>{t("export")}</button>
              )}
              <button className="btn soft" onClick={() => input.current.click()}>{t("import")}</button>
              <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => { if (e.target.files[0]) load(e.target.files[0]); e.target.value = ""; }} />
            </>
          )}
        </div>
      </div>
      {!sessions.length && <div className="empty"><b>{t("noSessions")}</b><p className="quiet">{t("noSessionsSub")}</p></div>}
      {sessions.length > 0 && !found.length && <div className="empty"><b>{t("noMatch")}</b></div>}
      {byDay(found, "createdAt", lang).map(({ day, items }) => (
        <section key={day}>
          <h2 className="day">{day}</h2>
          {items.map((s) => (
            <Session key={s.id} session={s} lang={lang} t={t} open={open === s.id && !picked}
              picked={picked ? picked.has(s.id) : null}
              onHead={() => (picked ? flip(s.id) : setOpen(open === s.id ? null : s.id))} openTabs={openTabs} />
          ))}
        </section>
      ))}
      <div style={{ height: 80 }} />
    </>
  );
}

function Session({ session: s, lang, t, open, picked, onHead, openTabs }) {
  const [draft, setDraft] = useState("");
  const [name, setName] = useState(s.name);
  const [notes, setNotes] = useState(s.notes);
  useEffect(() => { setName(s.name); setNotes(s.notes); }, [s.name, s.notes]);
  const save = (key, value) => { if (value !== s[key]) editSession(s.id, { [key]: value }); };
  return (
    <article className="sess">
      <button className="head" aria-expanded={picked === null ? open : undefined} aria-pressed={picked ?? undefined} onClick={onHead}>
        {picked !== null && <input type="checkbox" className="pick" checked={picked} readOnly tabIndex={-1} aria-hidden="true" />}
        <span className="stack" aria-hidden="true" dir="ltr">{s.tabs.slice(0, 3).map((x, i) => <i key={i}><Fav tab={x} /></i>)}</span>
        <span className="main"><b className="cut">{s.name}</b><span className="quiet cut" style={{ display: "block", fontSize: 13 }}>{[clock(s.createdAt, lang), ...s.tags].join(", ")}</span></span>
        <span className="num" style={{ fontSize: 24, fontWeight: 750, letterSpacing: "-.03em" }}>{s.tabs.length}</span>
      </button>
      <div className={`fold ${open ? "on" : ""}`}><div>
        <div className="inner">
          <div className="btns" style={{ marginBottom: 8 }}>
            <button className="btn" disabled={!s.tabs.length} onClick={() => openTabs(s.tabs.map((x) => x.url), s.name)}>{t("openN", { n: s.tabs.length })}</button>
            <button className="btn soft" disabled={!s.tabs.length} onClick={() => openTabs(s.tabs.map((x) => x.url), s.name, true)}>{t("newWindow")}</button>
            <DeleteButton t={t} onDelete={() => send({ type: "DELETE_SESSIONS", ids: [s.id] })} />
          </div>
          <ul>
            {s.tabs.map((x, i) => (
              <li key={i} className="tab">
                <button title={x.url} onClick={() => openTabs([x.url], x.title)}><Fav tab={x} /><span className="cut">{x.title}</span></button>
                <IconButton label={`${t("removeTab")}: ${x.title}`} onClick={() => editSession(s.id, { tabs: s.tabs.filter((_, j) => j !== i) })}><X size={14} /></IconButton>
              </li>
            ))}
          </ul>
          <div className="edit">
            <label htmlFor={`n${s.id}`}>{t("name")}</label>
            <input id={`n${s.id}`} className="field" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => save("name", name.trim() || s.name)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            <label htmlFor={`o${s.id}`}>{t("notes")}</label>
            <textarea id={`o${s.id}`} className="field" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => save("notes", notes)} />
            <label htmlFor={`g${s.id}`}>{t("tags")}</label>
            {s.tags.length > 0 && <div className="btns">{s.tags.map((x) => <button key={x} className="tag" aria-label={`${t("del")}: ${x}`} onClick={() => save("tags", s.tags.filter((y) => y !== x))}>{x}<X size={12} /></button>)}</div>}
            <input id={`g${s.id}`} className="field" value={draft} placeholder={t("addTag")} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { const x = draft.trim(); if (e.key === "Enter" && x) { if (!s.tags.includes(x)) save("tags", [...s.tags, x]); setDraft(""); } }} />
          </div>
          {s.revisions.length > 0 && (
            <details style={{ marginTop: 12 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>{t("older")}</summary>
              {s.revisions.map((r) => (
                <div key={r.revisedAt} className="rowline" style={{ minHeight: 46 }}>
                  <div><span className="cut" style={{ display: "block", fontWeight: 600 }}>{r.name}</span><p className="quiet num">{dayAndTime(r.revisedAt, lang)}, {r.tabs.length}</p></div>
                  <button className="btn soft" onClick={() => editSession(s.id, { name: r.name, notes: r.notes || "", tags: r.tags || [], tabs: r.tabs })}>{t("restoreThis")}</button>
                </div>
              ))}
            </details>
          )}
        </div>
      </div></div>
    </article>
  );
}
const dayAndTime = (ms, lang) => new Date(ms).toLocaleString(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const ACTION = { declare: "aDeclare", restore: "aRestore", delete: "aDelete", archive: "aArchive", ghosts: "aGhosts", drive_backup: "aBackup", drive_restore: "aBackup" };
function Activity({ lang, t }) {
  const log = useStored(ACTIVITY_KEY, []);
  if (!log) return null;
  if (!log.length) return <div className="empty"><b>{t("noActivity")}</b></div>;
  return (
    <>
      {byDay(log, "at", lang).map(({ day, items }) => (
        <section key={day}>
          <h2 className="day">{day}</h2>
          {items.map((a) => (
            <div key={a.id} className="log">
              <span className="quiet num">{clock(a.at, lang)}</span>
              <div className="main"><b>{t(ACTION[a.type] || a.type)}</b>{a.name && <p className="quiet cut">{a.name}</p>}</div>
              {(a.tabs ?? a.count) != null && <span className="num" style={{ fontWeight: 700 }}>{a.tabs ?? a.count}</span>}
            </div>
          ))}
        </section>
      ))}
      <div style={{ padding: "14px 18px 80px" }}><button className="btn soft" onClick={() => setItem(ACTIVITY_KEY, [])}>{t("clearActivity")}</button></div>
    </>
  );
}

function Popup() {
  const { settings, lang, t, change } = usePage();
  const raw = useStored(STORAGE_KEY, []);
  const sessions = useMemo(() => raw?.map(upgradeSession).sort((a, b) => b.createdAt - a.createdAt), [raw]);
  const [view, setView] = useState("now");
  const [note, setNote] = useState(null);
  const windowId = useRef(null);
  const timer = useRef(null);
  useEffect(() => { chrome.windows?.getCurrent?.((w) => { windowId.current = w?.id; }); }, []);
  if (!settings || !sessions) return <div className="pop" />;
  const say = (text) => { setNote(text); clearTimeout(timer.current); timer.current = setTimeout(() => setNote(null), 2600); };
  // Must run directly in the click, or the browser refuses to open the panel.
  const openPanel = () => {
    if (chrome.sidePanel?.open) chrome.sidePanel.open({ windowId: windowId.current }).then(() => window.close(), () => {});
    else globalThis.browser?.sidebarAction?.open().then(() => window.close(), () => {});
  };
  const views = ["now", "saved", "activity"];
  const keys = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = views[(views.indexOf(view) + (lang === "ar" ? -step : step) + 3) % 3];
    setView(next); document.getElementById(`tab-${next}`).focus();
  };
  return (
    <div className="pop">
      <Locked settings={settings} t={t}>
        <header className="strip">
          <h1 className="vh">TabBankruptcy</h1>
          <div role="tablist" style={{ display: "flex", gap: 2, flex: 1 }} onKeyDown={keys}>
            {views.map((v) => (
              <button key={v} id={`tab-${v}`} role="tab" aria-selected={view === v} aria-controls="view" tabIndex={view === v ? 0 : -1} onClick={() => setView(v)}>{t(v)}</button>
            ))}
          </div>
          <IconButton label={t("panel")} onClick={openPanel}><PanelRight size={18} /></IconButton>
          <IconButton label={t("settings")} onClick={() => chrome.runtime.openOptionsPage()}><Settings size={18} /></IconButton>
        </header>
        <main className="view" id="view" role="tabpanel" aria-labelledby={`tab-${view}`} key={view}>
          {view === "now" && <Now settings={settings} change={change} t={t} />}
          {view === "saved" && <Saved sessions={sessions} lang={lang} t={t} say={say} />}
          {view === "activity" && <Activity lang={lang} t={t} />}
        </main>
        {note ? <div className="undo" role="status"><span>{note}</span></div> : <UndoBar t={t} />}
      </Locked>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<Popup />);
