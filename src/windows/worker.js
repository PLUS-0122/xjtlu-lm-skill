let socket, tabId, settings;
let creatingReader;
async function backgroundRead(op) {
  const contexts = await chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"]});
  if (!contexts.length) {
    creatingReader ??= chrome.offscreen.createDocument({
      url:"offscreen.html", reasons:["DOM_PARSER"], justification:"Read the signed-in Moodle dashboard and assignment HTML in the background."
    }).finally(() => { creatingReader = undefined; });
    await creatingReader;
  }
  return chrome.runtime.sendMessage({target:"moodle-reader",op});
}
function send(data) { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data)); }
async function selectDashboard() {
  const tabs = (await chrome.tabs.query({url: settings.pattern})).filter(t => t.url && new URL(t.url).origin === settings.site);
  const tab = tabs.find(t => t.id === tabId) || tabs.find(t => !new URL(t.url).pathname.includes("/login/"));
  if (tab) tabId = tab.id;
  return tab;
}
async function checkDashboard(confirmedPage = false) {
  const tab = await selectDashboard();
  if (!tab || (!confirmedPage && !["/", "/my/", "/my/index.php", "/my/courses.php"].includes(new URL(tab.url).pathname))) return;
  const result = await backgroundRead("status");
  if (result?.connected) send({event:"connected"});
}
async function connect() {
  if (socket && socket.readyState < WebSocket.CLOSING) return;
  try {
    const response = await fetch(chrome.runtime.getURL("connection.json"), {cache:"no-store"});
    settings = await response.json();
    socket = new WebSocket(settings.socket);
  } catch { setTimeout(connect, 1000); return; }
  socket.onopen = () => { checkDashboard().catch(() => {}); };
  socket.onclose = () => setTimeout(connect, 1000);
  socket.onmessage = async ({data}) => {
    const {id, op} = JSON.parse(data);
    if (op === "ping") return send({event:"pong"});
    if (op === "relogin") {
      const tab = await selectDashboard();
      if (tab) await chrome.tabs.update(tab.id, {url:settings.site + "/my/"});
      return;
    }
    if (op !== "status" && op !== "courses" && !/^attachments\/[1-9]\d*(?:\/[a-f0-9]{64})?$/.test(op)) return;
    try {
      const result = await backgroundRead(op);
      send({id, result:result || {error:"bridge_offline",message:"后台读取组件没有响应。"}});
    } catch { send({id, result:{error:"bridge_offline",message:"后台读取组件不可用。"}}); }
  };
}
chrome.runtime.onMessage.addListener((msg,sender) => {
  if (msg !== "dashboard" || !sender.tab || new URL(sender.url).origin !== settings?.site) return;
  tabId = sender.tab.id;
  checkDashboard(true).catch(() => {});
});
connect();
