import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { PATHS } from "./paths.js";
import { siteBase } from "./config.js";

export const site = siteBase();
if (site !== "https://core.xjtlu.edu.cn" && !/^http:\/\/127\.0\.0\.1:\d+$/.test(site)) throw new Error("Unsupported Learning Mall origin.");
export const profile = path.resolve(PATHS.home, "browser", new URL(site).host.replace(/:/g, "_"));
export const endpointFile = path.join(profile, "host.json");
export function loadEndpoint() {
  try { return JSON.parse(fs.readFileSync(endpointFile, "utf8")); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
}
export async function callHost(endpoint, command) {
  if (!endpoint) return null;
  if (!Number.isInteger(endpoint.port) || endpoint.port < 1 || endpoint.port > 65535 || !/^[a-f0-9]{64}$/.test(endpoint.key))
    throw new Error("Invalid local session configuration.");
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port: endpoint.port, path: "/" + command, method: "POST",
      headers: { Authorization: "Bearer " + endpoint.key }, agent: false }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { body += chunk; });
      res.on("error", reject);
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error("Local session holder rejected the request."));
        try { resolve(JSON.parse(body)); } catch { reject(new Error("Invalid reply from the local session holder.")); }
      });
    });
    req.setTimeout(40000, () => req.destroy(new Error("Local session holder timed out.")));
    req.on("error", e => e.code === "ECONNREFUSED" ? resolve(null) : reject(e));
    req.end();
  });
}
