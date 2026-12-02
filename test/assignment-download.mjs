import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// Test the real CLI using a fixture service. No browser or school session is needed.
const run = promisify(execFile);
const home = await fs.mkdtemp(path.join(os.tmpdir(), "lm-attachments-"));
const env = {...process.env, LM_HOME: home};
const dir = path.join(home, "files");
const profile = path.join(home, "browser", "core.xjtlu.edu.cn");
const cli = fileURLToPath(new URL("../bin/lm.js", import.meta.url));
const file = {id:"a".repeat(64), name:"CW2 data.csv"};
const bytes = Buffer.from("column\r\n42\r\n");
const key = randomUUID().replaceAll("-", "").repeat(2);
let expired = false;
const commands = [];
const server = http.createServer((req, res) => {
  commands.push(req.url);
  assert.equal(req.headers.authorization, "Bearer " + key);
  let result;
  if (expired) result = {error:"authrequired", message:"Login required"};
  else if (req.url === "/attachments/9001") result = {files:[file]};
  else if (req.url === "/attachments/9001/" + file.id) result = {...file, size:bytes.length, base64:bytes.toString("base64")};
  else throw new Error("Unexpected operation: " + req.url);
  res.end(JSON.stringify(result));
});
function download() { return run(process.execPath, [cli, "download-assignment", "9001", dir, "--browser", "--json"], {env}); }
try {
  await assert.rejects(download(), e => JSON.parse(e.stdout).error === "authrequired");
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  await fs.mkdir(profile, {recursive:true});
  await fs.writeFile(path.join(profile, "host.json"), JSON.stringify({port:server.address().port, key}));
  await download();
  await download();
  assert.deepEqual(await fs.readFile(path.join(dir,file.name)), bytes);
  await fs.writeFile(path.join(dir,file.name), "student's changes");
  await assert.rejects(download(), e => JSON.parse(e.stdout).message.includes("already exists"));
  assert.equal(await fs.readFile(path.join(dir,file.name),"utf8"), "student's changes");
  expired = true;
  await assert.rejects(download(), e => JSON.parse(e.stdout).error === "authrequired");
  assert.ok(commands.every(op => op.startsWith("/attachments/")));
  console.log("PASS: download, repeat, no overwrite, offline and expired sessions; no login or window requested.");
} finally {
  server.close();
  if (path.dirname(home) === os.tmpdir() && path.basename(home).startsWith("lm-attachments-"))
    await fs.rm(home, {recursive:true, force:true});
}
