import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { t } from "./i18n.js";
import { DEFAULT_SETTINGS, SETTINGS_KEY, UNDO_KEY, getItem, hashPin, setItem } from "./storage.js";

export const send = (msg) =>
  new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (r) => {
      void chrome.runtime.lastError;
      resolve(r || { ok: false });
    });
  });

/** A value in extension storage that follows changes made anywhere else. */
export function useStored(key, fallback) {
  const [value, setValue] = useState(undefined);
  const base = useRef(fallback);
  useEffect(() => {
    getItem(key, base.current).then(setValue);
    const listen = (changes, area) => {
      if (area === "local" && changes[key]) setValue(changes[key].newValue ?? base.current);
    };
    chrome.storage.onChanged.addListener(listen);
    return () => chrome.storage.onChanged.removeListener(listen);
  }, [key]);
  return value;
}

/** Settings, translations, theme and direction for one page. */
export function usePage() {
  const stored = useStored(SETTINGS_KEY, {});
  const settings = stored && {
    ...DEFAULT_SETTINGS, ...stored,
    autoArchive: { ...DEFAULT_SETTINGS.autoArchive, ...stored.autoArchive },
  };
  const lang = settings?.language || "en";
  const theme = settings?.theme || "system";
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const root = document.documentElement;
      root.classList.toggle("dark", theme === "dark" || (theme === "system" && dark.matches));
      root.lang = lang;
      root.dir = lang === "ar" ? "rtl" : "ltr";
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [theme, lang]);
  const tt = useCallback((key, vars) => t(lang, key, vars), [lang]);
  // Read again before writing, so two open pages don't undo each other.
  const change = useCallback(async (patch) => {
    await setItem(SETTINGS_KEY, { ...(await getItem(SETTINGS_KEY, {})), ...patch });
  }, []);
  return { settings, lang, t: tt, change };
}

export const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
};

export function Fav({ tab }) {
  const [bad, setBad] = useState(false);
  if (tab.favIconUrl && !bad) return <img className="fav" src={tab.favIconUrl} alt="" onError={() => setBad(true)} />;
  return <span className="fav none" aria-hidden="true">{(hostOf(tab.url) || tab.title || "?")[0]}</span>;
}

export function Switch({ on, onChange, label }) {
  return <button type="button" role="switch" className="switch" aria-checked={!!on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function IconButton({ label, children, ...rest }) {
  return <button type="button" className="icon" aria-label={label} title={label} {...rest}>{children}</button>;
}

/** Asks before deleting: the first press arms it, the second one deletes. */
export function DeleteButton({ onDelete, t: tt, children }) {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" className={`btn ${armed ? "danger" : "soft"}`} onBlur={() => setArmed(false)}
      onClick={() => (armed ? onDelete() : setArmed(true))}>
      {armed ? tt("sure") : children || tt("del")}
    </button>
  );
}

const UNDO_TEXT = { declare: "uDeclare", restore: "uRestore", delete: "uDelete", ghosts: "uGhosts" };

/** Stays for five minutes, also after the popup was closed and opened again. */
export function UndoBar({ t: tt }) {
  const undo = useStored(UNDO_KEY, null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(0, undo.expiresAt - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [undo]);
  if (!undo || undo.expiresAt < Date.now()) return null;
  return (
    <div className="undo" role="status" key={undo.at}>
      <span>{tt(UNDO_TEXT[undo.kind], { n: undo.n })}</span>
      <button className="btn" onClick={() => send({ type: "UNDO" })}>{tt("undo")}</button>
      <IconButton label={tt("dismiss")} onClick={() => setItem(UNDO_KEY, null)}><X size={16} /></IconButton>
    </div>
  );
}

/** Shows its children only after the right PIN, when a PIN is set. */
export function Locked({ settings, t: tt, children }) {
  const [open, setOpen] = useState(() => sessionStorage.getItem("tb_unlocked") === "1");
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState(false);
  if (open || !settings.pinEnabled || !settings.pinHash) return children;
  const unlock = async (e) => {
    e.preventDefault();
    const { hash } = await hashPin(pin, settings.pinSalt);
    if (hash === settings.pinHash) { sessionStorage.setItem("tb_unlocked", "1"); setOpen(true); }
    else { setWrong(true); setPin(""); }
  };
  return (
    <form className="lock" onSubmit={unlock}>
      <label htmlFor="pin" className="clear">{tt("enterPin")}</label>
      <input id="pin" className="field" type="password" inputMode="numeric" autoFocus value={pin}
        onChange={(e) => { setPin(e.target.value); setWrong(false); }} />
      <p role="alert">{wrong ? tt("wrongPin") : ""}</p>
      <button className="red">{tt("unlock")}</button>
    </form>
  );
}

export const saveFile = (name, data) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = `${name}-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** "today", "yesterday", or a date, in the reader's language. */
export const dayName = (ms, lang) => {
  const start = (d) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((start(ms) - start(Date.now())) / 86400000);
  if (days > -7) return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(days, "day");
  return new Date(ms).toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" });
};
export const clock = (ms, lang) => new Date(ms).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
export const byDay = (items, at, lang) => {
  const groups = [];
  for (const item of items) {
    const day = dayName(item[at], lang);
    if (groups.at(-1)?.day !== day) groups.push({ day, items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
};
