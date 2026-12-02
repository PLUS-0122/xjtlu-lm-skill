import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { loadEndpoint, callHost, profile } from "../core/host.js";

export async function browserCommand(command) {
  let result = await callHost(loadEndpoint(), command);
  if (!result && command === "login") {
    const host = fileURLToPath(new URL("../windows/session-host.mjs", import.meta.url));
    fs.mkdirSync(profile, {recursive:true,mode:0o700});
    const fd = process.env.LM_DEBUG ? fs.openSync(path.join(profile, "host.log"), "a", 0o600) : null;
    const child = spawn(process.execPath, [host], { detached: true, stdio: ["ignore","ignore",fd ?? "ignore"], windowsHide: true });
    if (fd !== null) fs.closeSync(fd);
    await new Promise((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
    child.unref();
    for (let i = 0; i < 120 && !result; i++) {
      await delay(150);
      result = await callHost(loadEndpoint(), "login");
    }
    if (!result) throw new Error("The session holder did not start. Run npm ci in the project directory.");
  }
  if (!result && command === "courses") result = { error: "authrequired", message: "Run lm login --browser to connect." };
  return result ?? { connected: false, stage: "stopped" };
}
