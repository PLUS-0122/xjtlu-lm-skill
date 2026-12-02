/** Terminal output: JSON mode, tables with CJK-aware alignment, human helpers. */

let jsonMode = false;
let debugMode = false;

export function setJson(v) {
  jsonMode = Boolean(v);
}
export function isJson() {
  return jsonMode;
}
export function setDebug(v) {
  debugMode = Boolean(v);
}

export const log = {
  debug(msg) {
    if (debugMode) process.stderr.write(`[debug] ${msg}\n`);
  },
  step(msg) {
    if (!jsonMode) process.stderr.write(`\u2026 ${msg}\n`);
  },
  ok(msg) {
    if (!jsonMode) process.stdout.write(`${msg}\n`);
  },
  warn(msg) {
    process.stderr.write(`! ${msg}\n`);
  },
  error(msg) {
    process.stderr.write(`error: ${msg}\n`);
  },
};

/** Print `raw` as JSON, or hand it to `render` for a human view. */
export function emit(raw, render) {
  if (jsonMode) {
    process.stdout.write(JSON.stringify(raw, null, 2) + "\n");
    return;
  }
  if (render) render(raw);
}

// ---------------------------------------------------------------------------
// Table rendering (display-width aware so Chinese course names line up)
// ---------------------------------------------------------------------------

function charWidth(cp) {
  if (cp < 0x1100) return 1;
  return /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\U0001f300-\U0001f64f\U0001f900-\U0001f9ff\U00020000-\U0003fffd]/.test(
    String.fromCodePoint(cp)
  )
    ? 2
    : 1;
}

export function displayWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += charWidth(ch.codePointAt(0));
  return w;
}

function pad(s, width) {
  const d = width - displayWidth(s);
  return d > 0 ? s + " ".repeat(d) : s;
}

function clip(s, max) {
  const flat = String(s).replace(/\s+/g, " ").trim();
  if (!max || displayWidth(flat) <= max) return flat;
  let out = "";
  let w = 0;
  for (const ch of flat) {
    const cw = charWidth(ch.codePointAt(0));
    if (w + cw > max - 1) break;
    out += ch;
    w += cw;
  }
  return out + "\u2026";
}

/**
 * @param {Array<object>} rows
 * @param {Array<string|{label:string,key?:string,value?:(r:any)=>any,max?:number}>} columns
 */
export function table(rows, columns, { max = 48, empty = "(nothing here)" } = {}) {
  const cols = columns.map((c) => (typeof c === "string" ? { label: c, key: c } : c));
  const body = (rows || []).map((r) =>
    cols.map((c) => {
      let v = typeof c.value === "function" ? c.value(r) : r?.[c.key];
      if (v === undefined || v === null) v = "";
      if (Array.isArray(v)) v = v.join(", ");
      if (typeof v === "boolean") v = v ? "yes" : "no";
      return clip(v, c.max ?? max);
    })
  );

  if (!body.length) {
    log.ok(empty);
    return;
  }

  const widths = cols.map((c, i) =>
    Math.max(displayWidth(c.label), ...body.map((r) => displayWidth(r[i])), 1)
  );
  const line = (cells) =>
    cells
      .map((v, i) => (i === cells.length - 1 ? v : pad(v, widths[i])))
      .join("  ")
      .replace(/\s+$/, "");

  process.stdout.write(line(cols.map((c) => c.label)) + "\n");
  process.stdout.write(widths.map((w) => "-".repeat(w)).join("  ") + "\n");
  for (const r of body) process.stdout.write(line(r) + "\n");
}

// ---------------------------------------------------------------------------
// Value formatting
// ---------------------------------------------------------------------------

/** Moodle timestamps are epoch SECONDS. */
export function toDate(v) {
  const n = Number(v);
  if (!n || Number.isNaN(n)) return null;
  return new Date(n * 1000);
}

export function fmtDate(v) {
  const d = toDate(v);
  if (!d) return "";
  const pad2 = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
}

/** "in 3d 4h", "2h ago", "" — for deadlines. */
export function fmtRelative(v) {
  const d = toDate(v);
  if (!d) return "";
  const diff = d.getTime() - Date.now();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  const unit =
    mins < 60
      ? `${mins}m`
      : mins < 1440
        ? `${Math.round(mins / 60)}h`
        : mins < 1440 * 30
          ? `${Math.round(mins / 1440)}d`
          : `${Math.round(mins / (1440 * 30))}mo`;
  return diff >= 0 ? `in ${unit}` : `${unit} ago`;
}

export function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v}B`;
  const units = ["KB", "MB", "GB"];
  let x = v / 1024;
  let i = 0;
  while (x >= 1024 && i < units.length - 1) {
    x /= 1024;
    i += 1;
  }
  return `${x.toFixed(x < 10 ? 1 : 0)}${units[i]}`;
}

/** Strip HTML tags — Moodle returns summary/intro as HTML. */
export function stripHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
