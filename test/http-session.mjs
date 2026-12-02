import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { nativeLogin } from "../src/core/form-login.js";

const cli = fileURLToPath(new URL("../bin/lm.js", import.meta.url));
const run = promisify(execFile);
const home = await fs.mkdtemp(path.join(os.tmpdir(), "lm-direct-"));
const cookie = randomUUID().replaceAll("-", "");
const bytes = Buffer.from("%PDF-1.4\nfixture\n%%EOF\n");
const attachment = "/pluginfile.php/42/mod_assign/introattachment/0/Brief.pdf";
let valid = true;
let sso = false;
let formPosts = 0;
let site;
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, site);
  if (url.pathname === "/login/index.php") {
    if (sso) return res.writeHead(302, {Location:"https://sso.invalid/login"}).end();
    if (req.method === "GET") {
      res.setHeader("Set-Cookie", "MoodleSession=initial; Path=/; HttpOnly");
      return res.end('<form action="/login/index.php" method="post"><input type="hidden" name="logintoken" value="fixture"><input name="username"><input type="password" name="password"></form>');
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const fields = new URLSearchParams(body);
    assert.equal(fields.get("logintoken"), "fixture");
    assert.equal(fields.get("password"), "fixture-only");
    assert.equal(req.headers.cookie, "MoodleSession=initial");
    formPosts++;
    return res.writeHead(303, {Location:"/my/", "Set-Cookie":"MoodleSession=" + cookie + "; HttpOnly; Path=/"}).end();
  }
  if (!valid || req.headers.cookie !== "MoodleSession=" + cookie)
    return res.writeHead(302, {Location:"https://sso.invalid/login"}).end();
  if (url.pathname === "/my/") return res.end('<div id="user-menu-toggle"></div><input name="sesskey" value="dashboard-key">');
  if (url.pathname === "/lib/ajax/service.php") {
    assert.equal(req.method, "POST");
    assert.equal(url.searchParams.get("sesskey"), "dashboard-key");
    let body = "";
    for await (const chunk of req) body += chunk;
    const [call] = JSON.parse(body);
    const first = call.args.offset === 0;
    return res.end(JSON.stringify([{data:{nextoffset:first ? 1 : 0, courses:[{id:first ? 1 : 2, fullname:first ? "Example course" : "Lab"}]}}]));
  }
  if (url.pathname === "/mod/assign/view.php" && url.searchParams.get("id") === "9001")
    return res.end('<html><body id="page-mod-assign-view"><a href="' + attachment + '">Brief</a><a href="https://external.invalid' + attachment + '">Other</a></body></html>');
  if (url.pathname === attachment) return res.writeHead(200, {"Content-Type":"application/pdf"}).end(bytes);
  res.writeHead(404).end();
});
const env = {...process.env, LM_HOME:home};
delete env.LM_MOODLE_SESSION;
const command = (args, withSession = false) => run(process.execPath, [cli, ...args, "--json"], {
  env:withSession ? {...env, LM_MOODLE_SESSION:cookie} : env, windowsHide:true
}).then(({stdout}) => JSON.parse(stdout));

try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  site = "http://127.0.0.1:" + server.address().port;
  await fs.writeFile(path.join(home, "config.json"), JSON.stringify({site}));
  assert.equal((await command(["status"])).stage, "login_required");
  await assert.rejects(command(["courses"]), e => JSON.parse(e.stdout).error === "authrequired");
  const grant = await nativeLogin(site, async () => ({username:"fixture", password:"fixture-only"}));
  assert.equal(grant, cookie);
  assert.equal(formPosts, 1);
  sso = true;
  await assert.rejects(nativeLogin(site, () => assert.fail("must not prompt for SSO credentials")), {code:"authrequired"});
  const persistent = process.platform === "win32";
  if (persistent) {
    assert.equal((await command(["login"], true)).connected, true);
    const sealed = await fs.readFile(path.join(home, "http", new URL(site).host.replace(":", "_"), "session.dpapi"), "utf8");
    assert.ok(sealed.length > 0 && !sealed.includes(cookie));
  }
  const status = await command(["status"], !persistent);
  assert.equal(status.transport, "http");
  assert.equal(status.windowVisible, false);
  const courses = await command(["courses"], !persistent);
  assert.deepEqual(courses, {courses:[{id:1,name:"Example course"},{id:2,name:"Lab"}],complete:true});
  const folder = path.join(home, "downloads");
  const result = await command(["download-assignment","9001",folder], !persistent);
  assert.deepEqual(result.files, [path.join(folder,"Brief.pdf")]);
  assert.deepEqual(await fs.readFile(result.files[0]), bytes);
  valid = false;
  await assert.rejects(command(["download-assignment","9001",folder], !persistent), e => JSON.parse(e.stdout).error === "authrequired");
  assert.equal((await command(["status"], !persistent)).stage, "login_required");
  assert.equal((await command(["close"])).stage, "stopped");
  valid = true;
  await assert.rejects(command(["courses"]), e => JSON.parse(e.stdout).error === "authrequired");
  assert.ok(!(await fs.readdir(home)).includes("browser"));
  console.log("PASS: browser-free native sign-in, SSO handoff, independent CLI processes, paginated courses, PDF download, expiry and local sign-out.");
} finally {
  await new Promise(resolve => server.close(resolve));
  if (path.dirname(home) === os.tmpdir() && path.basename(home).startsWith("lm-direct-"))
    await fs.rm(home, {recursive:true, force:true});
}
