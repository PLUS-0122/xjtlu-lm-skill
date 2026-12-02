import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const home = await fs.mkdtemp(path.join(os.tmpdir(), "lm-agent-"));
const runner = fileURLToPath(new URL("../run.mjs", import.meta.url));
const env = {...process.env, LM_HOME:home, LM_FIXTURE_HEADLESS:"1"};
delete env.LM_MOODLE_SESSION;
const run = promisify(execFile);
const invoke = (...args) => run(process.execPath, [runner, ...args], {env,windowsHide:true,timeout:60000})
  .then(r => JSON.parse(r.stdout), e => { if (e.stdout) return JSON.parse(e.stdout); throw e; });
let version = 1, grants = 0, offline = false;
const file = "/pluginfile.php/42/mod_assign/introattachment/0/Brief.pdf";
const pdf = Buffer.from("%PDF-1.7\n%%EOF\n");
const server = http.createServer((req,res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (offline) return res.writeHead(503).end();
  if (url.pathname === "/fixture-login" && req.headers["sec-fetch-dest"] === "document") {
    grants++;
    return res.writeHead(302, {"Set-Cookie":"fixture=" + version + "; HttpOnly; SameSite=Lax; Path=/", Location:"/my/"}).end();
  }
  if (req.headers.cookie !== "fixture=" + version) return res.writeHead(302,{Location:"/fixture-login"}).end();
  if (url.pathname === "/my/") return res.writeHead(200,{"Content-Type":"text/html"}).end('<div id="user-menu-toggle"></div><input name="sesskey" value="fixture">');
  if (url.pathname === "/lib/ajax/service.php") return res.end(JSON.stringify([{data:{nextoffset:0,courses:[{id:101,fullname:"Example course"}]}}]));
  if (url.pathname === "/mod/assign/view.php") return res.end('<html><body id="page-mod-assign-view"><a href="' + file + '">Brief</a></body></html>');
  if (url.pathname === file) return res.writeHead(200,{"Content-Type":"application/pdf"}).end(pdf);
  res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
await fs.writeFile(path.join(home,"config.json"), JSON.stringify({site:"http://127.0.0.1:" + server.address().port}));
try {
  assert.equal((await invoke("status")).stage,"stopped");
  offline = true;
  assert.equal((await invoke("connect")).error,"site_unavailable");
  assert.equal((await invoke("status")).stage,"stopped");
  offline = false;
  const [list, connected] = await Promise.all([invoke("courses"), invoke("connect")]);
  assert.deepEqual(list.courses,[{id:101,name:"Example course"}],JSON.stringify(list));
  assert.ok(connected.connected,JSON.stringify(connected));
  assert.equal(grants,1);
  assert.equal((await invoke("status")).windowVisible,false);
  const files = await invoke("download-assignment","9001", path.join(home,"files"));
  assert.deepEqual(await fs.readFile(files.files[0]),pdf);
  assert.equal(grants,1);
  offline = true;
  assert.equal((await invoke("courses")).error,"query_failed");
  offline = false;
  version++;
  assert.ok((await invoke("connect")).connected);
  assert.equal(grants,2);
  assert.equal((await invoke("status")).windowVisible,false);
  console.log("PASS: cold start, concurrent requests share one login, resume, background download, network failure, single reauthentication.");
} finally {
  await invoke("stop");
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  if (path.dirname(home) === os.tmpdir() && path.basename(home).startsWith("lm-agent-")) {
    await delay(700);
    await fs.rm(home, {recursive:true,force:true,maxRetries:6,retryDelay:200});
  }
}
