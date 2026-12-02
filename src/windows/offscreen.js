// This document is never a desktop tab. Edge manages all school credentials.
const settings = fetch(chrome.runtime.getURL("connection.json")).then(r => r.json());
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab || message?.target !== "moodle-reader") return false;
  const {op} = message;
  if (op !== "status" && op !== "courses" && !/^attachments\/[1-9]\d*(?:\/[a-f0-9]{64})?$/.test(op)) return false;
  settings.then(({site}) => createMoodleReader({
    DOMParser, location:new URL(site),
    fetch(resource, options) {
      const url = new URL(resource, site);
      if (url.origin !== site) throw new Error("Unexpected school origin.");
      return fetch(url, {...options, mode:"cors", credentials:"include"});
    }
  })(op)).then(reply, () => reply({error:"query_failed",message:"后台读取失败。"}));
  return true;
});
