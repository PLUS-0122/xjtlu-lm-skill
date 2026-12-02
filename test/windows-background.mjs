import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("../bin/lm.js", import.meta.url));
const home = path.join(os.tmpdir(), "lm-win-" + randomUUID());
await fs.mkdir(home);
let signedIn = true;
let credentialIssued = false;
let lookups = 0;
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/fixture-login" && !credentialIssued) {
    credentialIssued = true;
    return res.writeHead(302, { "Set-Cookie": "local_fixture=yes; HttpOnly; SameSite=Lax; Path=/", Location: "/my/" }).end();
  }
  if (!signedIn || !req.headers.cookie?.includes("local_fixture=yes")) {
    if (url.pathname === "/fixture-login") return res.end("Test session expired");
    return res.writeHead(302, { Location: "/fixture-login" }).end();
  }
  if (url.pathname === "/my/") return res.writeHead(200, { "Content-Type": "text/html" }).end('<div id="user-menu-toggle">Test</div><script>window.M={cfg:{"sesskey":"fixture"}}</script>');
  if (url.pathname === "/lib/ajax/service.php" && req.method === "POST" && url.searchParams.get("sesskey") === "fixture") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const [call] = JSON.parse(body);
    if (call.methodname === "core_course_get_enrolled_courses_by_timeline_classification") {
      const next = call.args.offset === 0;
      lookups++;
      const courses = next ? [{ id: 1, fullname: "First course" }] : [{ id: 2, fullname: "Second course" }];
      return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify([{ data: { courses, nextoffset: next ? 1 : 0 } }]));
    }
  }
  res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
await fs.writeFile(path.join(home, "config.json"), JSON.stringify({site: "http://127.0.0.1:" + server.address().port}));
const env = { ...process.env, LM_HOME: home, LM_DEBUG:"1" };
async function invoke(op) {
  try { const { stdout } = await run(process.execPath, [cli, op, "--browser", "--json"], { env }); return JSON.parse(stdout); }
  catch (e) { if (e.stdout) return JSON.parse(e.stdout); throw e; }
}
async function verifyHiddenSession() {
  let status;
  for (let i = 0; i < 50; i++) {
    status = await invoke("status");
    if (status.connected || status.error) break;
    await delay(250);
  }
  assert.equal(status.connected, true, JSON.stringify(status));
  assert.equal(status.windowVisible, false);
}
try {
  assert.equal((await invoke("status")).stage, "stopped");
  assert.equal((await invoke("courses")).error, "authrequired");
  const start = await invoke("login");
  assert.ok(!start.error, JSON.stringify(start));
  await verifyHiddenSession();
  const result = await invoke("courses");
  assert.deepEqual(result, { courses: [{id: 1, name: "First course"}, {id: 2, name: "Second course"}], complete: true });
  assert.equal(lookups, 2);
  assert.equal((await invoke("status")).windowVisible, false);
  signedIn = false;
  assert.equal((await invoke("courses")).error, "authrequired");
  assert.equal((await invoke("status")).stage, "login_required");
  signedIn = true;
  await invoke("login");
  await verifyHiddenSession();
  assert.equal((await invoke("close")).stage, "stopped");
  credentialIssued = false;
  const restarted = await invoke("login");
  assert.ok(!restarted.error, JSON.stringify(restarted));
  await verifyHiddenSession();
  console.log("PASS: independent Windows processes, hidden login window, authenticated pagination, silent expiry, explicit re-login and restart.");
} catch (err) {
  console.error(err.message);
  const log = path.join(home,"browser","127.0.0.1_"+server.address().port,"host.log");
  console.error((await fs.readFile(log,"utf8").catch(()=>"")).slice(-2200));
  throw err;
} finally {
  await invoke("close").catch(() => {});
  server.close();
  if (path.dirname(path.resolve(home)) === path.resolve(os.tmpdir()) && /^lm-win-[a-f0-9-]{36}$/.test(path.basename(home)))
    await fs.rm(home, { recursive: true, force: true }).catch(() => {});
}
