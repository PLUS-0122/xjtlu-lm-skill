import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { DOMParser } from "linkedom";
import shared from "./moodle-reader.cjs";
import { site } from "./host.js";
import { PATHS } from "./paths.js";
import { nativeLogin } from "./form-login.js";

const sessionDirectory = path.join(PATHS.home, "http", new URL(site).host.replace(/:/g, "_"));
const sessionPath = path.join(sessionDirectory, "session.dpapi");
const loginMessage = "在自己的终端运行 lm login 绑定有效的 Learning Mall 会话。";
const authError = () => ({error:"authrequired", message:loginMessage});

function sessionValue(input) {
  const value = input.trim().replace(/^MoodleSession=/, "");
  if (!/^[a-zA-Z0-9,_-]{1,256}$/.test(value)) throw new Error("请输入单个 MoodleSession 值。");
  return value;
}

// DPAPI binds the stored session to this Windows user and the configured site.
// The credential is passed on stdin, never on the process command line.
function dpapi(input, protect) {
  if (process.platform !== "win32") throw new Error("持久保存会话需要 Windows。也可仅为当前进程提供 LM_MOODLE_SESSION。");
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$text = [Console]::In.ReadToEnd()",
    "$entropy = [Text.Encoding]::UTF8.GetBytes($env:LM_DPAPI_SITE)",
    "$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser",
    protect
      ? "$bytes = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($text), $entropy, $scope)"
      : "$bytes = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($text), $entropy, $scope)",
    protect ? "[Console]::Write([Convert]::ToBase64String($bytes))" : "[Console]::Write([Text.Encoding]::UTF8.GetString($bytes))"
  ].join("\n");
  const powershell = path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const proc = spawnSync(powershell, ["-NoProfile","-NonInteractive","-Command",command], {
    input, encoding:"utf8", windowsHide:true, timeout:15000, env:{...process.env, LM_DPAPI_SITE:site}
  });
  if (proc.status !== 0 || !proc.stdout) throw new Error("Windows 无法处理此用户的本地会话。");
  return proc.stdout;
}

async function savedSession() {
  try { return sessionValue(dpapi(await fs.readFile(sessionPath, "utf8"), false)); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
}

function httpReader(cookie) {
  if (!cookie) return async () => authError();
  return shared.createMoodleReader({
    DOMParser,
    location:new URL(site),
    fetch(resource, options) {
      const url = new URL(resource, site);
      if (url.origin !== site || url.username || url.password) throw new Error("Invalid school request.");
      return fetch(url, {...options, redirect:"manual", headers:{...options.headers, Cookie:"MoodleSession=" + cookie}});
    }
  });
}

export async function directReader() {
  const value = process.env.LM_MOODLE_SESSION;
  return httpReader(value ? sessionValue(value) : await savedSession());
}

async function promptLocal(label, secret = true) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw Object.assign(new Error(loginMessage), {code:"authrequired"});
  const muted = new Writable({write(_chunk, _encoding, done) { done(); }});
  const prompt = createInterface({input:process.stdin, output:secret ? muted : process.stderr, terminal:true});
  process.stderr.write(label + " ");
  try { return await prompt.question(""); }
  finally { prompt.close(); process.stderr.write("\n"); }
}

export async function bindSession(pasteSession) {
  let value;
  if (process.env.LM_MOODLE_SESSION) value = sessionValue(process.env.LM_MOODLE_SESSION);
  else if (pasteSession) value = sessionValue(await promptLocal("输入你自己的 Learning Mall MoodleSession（输入隐藏）"));
  else {
    if (!process.stdin.isTTY || !process.stderr.isTTY) throw Object.assign(new Error(loginMessage), {code:"authrequired"});
    value = await nativeLogin(site, async () => ({
      username:await promptLocal("Moodle 站内账号", false),
      password:await promptLocal("Moodle 站内密码（输入隐藏）")
    }));
  }
  const status = await httpReader(value)("status");
  if (status.error === "authrequired") return {error:"authrequired", message:"会话未通过学校验证。使用学校统一登录的账号可在完成认证后用 lm login --session 绑定。"};
  if (!status.connected) return status;
  const sealed = dpapi(value, true);
  await fs.mkdir(sessionDirectory, {recursive:true, mode:0o700});
  const temp = sessionPath + "." + randomUUID();
  try {
    await fs.writeFile(temp, sealed, {flag:"wx", mode:0o600});
    await fs.rename(temp, sessionPath);
  } finally { await fs.rm(temp, {force:true}); }
  return {...status, transport:"http", windowVisible:false};
}

export async function clearSession() {
  await fs.rm(sessionPath, {force:true});
  return {connected:false, stage:"stopped", ...(process.env.LM_MOODLE_SESSION && {message:"已清除保存的会话。LM_MOODLE_SESSION 仍由调用方提供。"})};
}
