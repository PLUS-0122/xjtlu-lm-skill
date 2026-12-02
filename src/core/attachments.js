import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { callHost, loadEndpoint } from "./host.js";

function safeName(name) {
  return typeof name === "string" && name.length > 0 && name.length <= 240 &&
    !/[<>:"/\\|?*\u0000-\u001f]|[ .]$/.test(name) &&
    !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name);
}

export function browserReader() {
  const endpoint = loadEndpoint();
  return async operation => {
    const result = await callHost(endpoint, operation);
    if (!result) throw Object.assign(new Error("No active school session. No window was opened."), {code:"authrequired"});
    return result;
  };
}

export async function downloadAssignment(id, destination, reader) {
  if (!/^[1-9]\d*$/.test(id)) throw new Error("Expected a numeric Moodle assignment ID.");
  async function read(suffix = "") {
    const result = await reader("attachments/" + id + suffix);
    if (result.error) throw Object.assign(new Error(result.message), {code:result.error});
    return result;
  }
  const { files } = await read();
  if (!Array.isArray(files)) throw new Error("Unexpected assignment listing.");
  const folder = path.resolve(destination);
  const saved = [];
  const seen = new Set();
  for (const {id, name} of files) {
    if (!safeName(name) || !/^[a-f0-9]{64}$/.test(id) || seen.has(name.toLowerCase()))
      throw new Error("Unsafe or duplicate attachment name.");
    seen.add(name.toLowerCase());
  }
  for (const file of files) {
    const result = await read("/" + file.id);
    const bytes = Buffer.from(result.base64, "base64");
    if (result.id !== file.id || result.name !== file.name || bytes.length !== result.size)
      throw new Error("Attachment metadata did not match the downloaded file.");
    await fs.mkdir(folder, {recursive:true});
    const target = path.join(folder, file.name);
    const temp = path.join(folder, ".lm-" + randomUUID() + ".part");
    try {
      await fs.writeFile(temp, bytes, {flag:"wx"});
      try { await fs.copyFile(temp, target, fs.constants.COPYFILE_EXCL); }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        if (!(await fs.readFile(target)).equals(bytes)) throw new Error("Different file already exists: " + target);
      }
      saved.push(target);
    } finally { await fs.rm(temp, {force:true}); }
  }
  return {assignment:id, files:saved};
}
