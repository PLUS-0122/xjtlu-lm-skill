#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";
import { callHost, loadEndpoint, site } from "../src/core/host.js";
import { directReader } from "../src/core/http-session.js";
import { downloadAssignment } from "../src/core/attachments.js";
import { browserCommand } from "../src/agent/browser.js";

async function agentReader() {
  let read = await directReader();
  let usingBrowser = false;
  let loginAttempted = false;
  return async operation => {
    let result = await read(operation);
    if (result?.error !== "authrequired") return result;
    if (!usingBrowser) {
      usingBrowser = true;
      read = async op => (await callHost(loadEndpoint(), op)) || {error:"authrequired",message:"LM 未连接。"};
      result = await read(operation);
      if (operation === "status" && !result.error && !result.connected)
        result = {error:"authrequired",message:"需要学校认证。"};
    }
    if (result.error !== "authrequired" || loginAttempted) return result;
    loginAttempted = true;
    // Report a school outage before putting a fresh login window on the desktop.
    if (!await callHost(loadEndpoint(), "status")) {
      const page = await fetch(site + "/login/index.php", {redirect:"manual", signal:AbortSignal.timeout(10000)});
      await page.body?.cancel();
      if (page.status >= 400) return {error:"site_unavailable",message:"学校登录页暂不可用 (HTTP " + page.status + ")。"};
    }
    let login = await browserCommand("login");
    if (login.stage === "login_pending") process.stderr.write("等待学校登录，完成后将继续当前任务。\n");
    const deadline = Date.now() + 610000;
    while (login.stage === "login_pending" && Date.now() < deadline) {
      await delay(800);
      login = await read("status");
    }
    if (login.error) return login;
    if (!login.connected) return {error:"login_timeout",message:"尚未完成学校认证。"};
    return read(operation);
  };
}

async function main([action, ...args]) {
  if ((action === "status" || action === "stop") && !args.length) {
    if (action === "stop") return browserCommand("close");
    const direct = await (await directReader())("status");
    if (direct.connected) return {...direct, transport:"http"};
    if (direct.error !== "authrequired") return direct;
    return browserCommand("status");
  }
  if ((action === "connect" || action === "courses") && !args.length)
    return (await agentReader())(action === "connect" ? "status" : "courses");
  if (action === "download-assignment" && args.length === 2)
    return downloadAssignment(args[0], args[1], await agentReader());
  throw new Error("Expected connect, courses, status, stop or download-assignment <id> <directory>.");
}
try {
  const result = await main(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (result.error) process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify({error:error.code || "failed",message:error.message}));
  process.exitCode = 1;
}
