/** Persistent config: which site, language, auto-sync policy. */
import { PATHS, readJson, writeJson } from "./paths.js";

export const DEFAULT_CONFIG = {
  /** LM Core is a Moodle site; every request is relative to this. */
  site: "https://core.xjtlu.edu.cn",
  /** Optional Moodle language pack for page scrapes (`en`, `zh_cn`). */
  lang: "en",
  /** Re-probe the site's AJAX method catalogue automatically when stale. */
  autoSync: true,
  /** Minimum seconds between automatic staleness probes. */
  syncCheckIntervalSec: 6 * 60 * 60,
  lastCheckAt: 0,
  /** Extra seconds added on top of `now` when listing deadlines. */
  deadlineHorizonDays: 30,
};

export function getConfig() {
  return { ...DEFAULT_CONFIG, ...(readJson(PATHS.config, {}) || {}) };
}

export function saveConfig(patch) {
  const next = { ...getConfig(), ...patch };
  writeJson(PATHS.config, next);
  return next;
}

export function siteBase(cfg = getConfig()) {
  return String(cfg.site || DEFAULT_CONFIG.site).replace(/\/+$/, "");
}

/** Append `?lang=` to a site-relative path when a language is configured. */
export function withLang(pathname, cfg = getConfig()) {
  if (!cfg.lang) return pathname;
  const sep = pathname.includes("?") ? "&" : "?";
  return `${pathname}${sep}lang=${encodeURIComponent(cfg.lang)}`;
}
