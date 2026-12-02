/**
 * Where the CLI keeps its state.
 *
 * Everything lives in one directory (default `~/.lmcore/`, override with
 * `LM_HOME`) so an agent can reason about it as a single unit:
 *
 *   cookie.txt    the MoodleSession cookie the user pasted (mode 0600)
 *   session.json  derived: sesskey, userId, display name, site
 *   manifest.json cached catalogue of AJAX methods the site actually accepts
 *   config.json   site URL, auto-sync switches
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = process.env.LM_HOME || path.join(os.homedir(), ".lmcore");

export const PATHS = {
  home: HOME,
  cookie: path.join(HOME, "cookie.txt"),
  session: path.join(HOME, "session.json"),
  manifest: path.join(HOME, "manifest.json"),
  config: path.join(HOME, "config.json"),
};

export function ensureHome() {
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
}

export function fileExists(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function readJson(p, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJson(p, obj) {
  ensureHome();
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + "\n", { mode: 0o600 });
  try {
    fs.chmodSync(p, 0o600);
  } catch {
    /* best effort on filesystems without POSIX modes */
  }
}

export function readText(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

export function writeText(p, text) {
  ensureHome();
  fs.writeFileSync(p, text, { mode: 0o600 });
  try {
    fs.chmodSync(p, 0o600);
  } catch {
    /* ignore */
  }
}

export function removeFile(p) {
  try {
    fs.rmSync(p);
    return true;
  } catch {
    return false;
  }
}
