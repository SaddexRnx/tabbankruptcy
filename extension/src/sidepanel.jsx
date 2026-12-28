import React, { useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { X } from "lucide-react";
import { AUTO_ARCHIVE_KEY, getItem, setItem } from "./storage.js";
import { DeleteButton, Fav, IconButton, Locked, Switch, UndoBar, byDay, clock, hostOf, saveFile, send, usePage, useStored } from "./ui.jsx";
import "./index.css";

const drop = async (ids) => setItem(AUTO_ARCHIVE_KEY, (await getItem(AUTO_ARCHIVE_KEY, [])).filter((x) => !ids.includes(x.id)));

function Panel() {
  const { settings, lang, t, change } = usePage();
  const items = useStored(AUTO_ARCHIVE_KEY, []);
  const [query, setQuery] = useState("");
  const [site, setSite] = useState("");
  const [note, setNote] = useState(null);
  const input = useRef(null);
  const sorted = useMemo(() => [...(items || [])].sort((a, b) => b.archivedAt - a.archivedAt), [items]);
  const sites = useMemo(() => [...new Set(sorted.map((x) => hostOf(x.url)).filter(Boolean))].sort(), [sorted]);
  const q = query.trim().toLowerCase();
  const found = sorted.filter((x) => (!site || hostOf(x.url) === site) && (!q || `${x.title} ${x.url}`.toLowerCase().includes(q)));
  if (!settings || !items) return null;

  const say = (text) => { setNote(text); setTimeout(() => setNote(null), 2600); };
  // Taken out of the archive only once the tabs are open.
  const open = async (list) => {
    const r = await send({ type: "RESTORE_TABS", urls: list.map((x) => x.url), name: t("archive") });
    if (r.ok) await drop(list.map((x) => x.id));
  };
  const load = async (file) => {
    try {
      const data = JSON.parse(await file.text());
      const list = (Array.isArray(data) ? data : data.items).filter((x) => typeof x?.url === "string");
      const have = await getItem(AUTO_ARCHIVE_KEY, []);
      const seen = new Set(have.map((x) => x.url));
      const fresh = list.filter((x) => !seen.has(x.url)).map((x) => ({
        id: crypto.randomUUID(), url: x.url, title: x.title || x.url, favIconUrl: x.favIconUrl || "", archivedAt: x.archivedAt || Date.now(),
      }));
      await setItem(AUTO_ARCHIVE_KEY, [...fresh, ...have]);
      say(`${t("import")}: ${fresh.length}`);
    } catch { say(t("importBad")); }
  };
  const on = settings.autoArchive.enabled;
  return (
    <Locked settings={settings} t={t}>
      <div className="side">
        <header>
          <h1 style={{ flex: 1 }}>{t("archive")}</h1>
          <Switch on={on} label={t("archive")} onChange={(enabled) => change({ autoArchive: { ...settings.autoArchive, enabled } })} />
        </header>
        <p className="quiet" style={{ padding: "4px 14px 0" }}>{on ? t("archiveOn", { n: settings.autoArchive.idleMinutes }) : t("archiveOff")}</p>
        <div className="tools">
          {items.length > 0 && (
            <>
              <input className="field" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
              {sites.length > 1 && (
                <select className="field" value={site} onChange={(e) => setSite(e.target.value)} aria-label={t("allSites")}>
                  <option value="">{t("allSites")}</option>{sites.map((x) => <option key={x}>{x}</option>)}
                </select>
              )}
            </>
          )}
          <div className="line">
            {found.length > 0 && <button className="btn" onClick={() => open(found)}>{t("openN", { n: found.length })}</button>}
            {items.length > 0 && <button className="btn soft" onClick={() => saveFile("tabbankruptcy-archive", { app: "TabBankruptcy", kind: "auto_archive", version: 1, items: sorted })}>{t("export")}</button>}
            <button className="btn soft" onClick={() => input.current.click()}>{t("import")}</button>
            <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => { if (e.target.files[0]) load(e.target.files[0]); e.target.value = ""; }} />
            {items.length > 0 && <DeleteButton t={t} onDelete={() => setItem(AUTO_ARCHIVE_KEY, [])}>{t("clearAll")}</DeleteButton>}
          </div>
        </div>
        {!items.length && <div className="empty"><b>{t("archEmpty")}</b><p className="quiet">{on ? t("archEmptyOn") : t("archEmptyOff")}</p></div>}
        {items.length > 0 && !found.length && <div className="empty"><b>{t("noMatch")}</b></div>}
        {byDay(found, "archivedAt", lang).map(({ day, items: list }) => (
          <section key={day}>
            <h2 className="day" style={{ paddingInline: 14 }}>{day}</h2>
            <ul className="file">
              {list.map((x) => (
                <li key={x.id} className="tab">
                  <button title={x.url} onClick={() => open([x])}>
                    <Fav tab={x} />
                    <span style={{ minWidth: 0 }}><span className="cut" style={{ display: "block", fontWeight: 600 }}>{x.title}</span><span className="quiet cut" style={{ display: "block", fontSize: 13 }}>{clock(x.archivedAt, lang)}, {hostOf(x.url)}</span></span>
                  </button>
                  <IconButton label={`${t("del")}: ${x.title}`} onClick={() => drop([x.id])}><X size={15} /></IconButton>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {note ? <div className="undo" role="status"><span>{note}</span></div> : <UndoBar t={t} />}
      </div>
    </Locked>
  );
}
ReactDOM.createRoot(document.getElementById("root")).render(<Panel />);
