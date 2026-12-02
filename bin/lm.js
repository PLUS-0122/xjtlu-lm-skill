#!/usr/bin/env node
import { browserCommand } from "../src/agent/browser.js";
import { emit, setJson, table } from "../src/core/ui.js";
import { browserReader, downloadAssignment } from "../src/core/attachments.js";
import { bindSession, clearSession, directReader } from "../src/core/http-session.js";

const help = "lm login [--session] | status | courses | close [--json]\nlm download-assignment <assignment-id> <directory> [--json]\nDefault: direct HTTP, no browser. Use --browser for the legacy Edge session.";
const args = process.argv.slice(2);
const json = args.includes("--json");
const useBrowser = args.includes("--browser");
const commands = args.filter(a => a !== "--json" && a !== "--browser");
const [command] = commands;
setJson(json);

async function httpCommand() {
  if (command === "login") return bindSession(commands[1] === "--session");
  if (command === "close") return clearSession();
  const read = await directReader();
  const result = await read(command);
  if (command === "status") {
    if (result.error === "authrequired") return {connected:false, stage:"login_required", transport:"http", windowVisible:false};
    if (result.connected) return {...result, transport:"http", windowVisible:false};
  }
  return result;
}

async function run() {
  if (!command || ["--help", "-h", "help"].includes(command)) return console.log(help);
  if (command === "download-assignment") {
    if (commands.length !== 3) throw new Error(help);
    const read = useBrowser ? browserReader() : await directReader();
    const result = await downloadAssignment(commands[1], commands[2], read);
    return emit(result, data => console.log(data.files.length ? data.files.join("\n") : "No linked assignment attachments."));
  }
  const sessionLogin = !useBrowser && command === "login" && commands.length === 2 && commands[1] === "--session";
  if ((!sessionLogin && commands.length !== 1) || !["login", "status", "courses", "close"].includes(command)) throw new Error(help);
  const result = useBrowser ? await browserCommand(command) : await httpCommand();
  if (result.error) throw Object.assign(new Error(result.message), {code: result.error});
  emit(result, data => {
    if (command === "courses") { table(data.courses, ["id", "name"]); if (!data.complete) console.error("Course list is incomplete."); }
    else console.log(data.message || data.stage);
  });
}
run().catch(error => {
  if (json) console.log(JSON.stringify({error: error.code || "failed", message: error.message}));
  else console.error(error.message);
  process.exitCode = 1;
});
