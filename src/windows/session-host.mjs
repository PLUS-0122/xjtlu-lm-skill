import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer, WebSocket } from "ws";
import { profile, site, endpointFile, loadEndpoint } from "../core/host.js";

const here = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(profile, {recursive:true, mode:0o700});
const lock = net.createServer(socket => socket.destroy());
try {
  const id = crypto.createHash("sha256").update(profile.toLowerCase()).digest("hex").slice(0,32);
  await new Promise((resolve,reject) => { lock.once("error",reject); lock.listen("\\\\.\\pipe\\LMCore-" + id,resolve); });
} catch (error) { if (error.code === "EADDRINUSE") process.exit(0); throw error; }

const key = crypto.randomBytes(32).toString("hex");
const bridgePath = "/bridge/" + crypto.randomBytes(32).toString("hex");
const bridge = new WebSocketServer({noServer:true, maxPayload:17*1024*1024});
const pending = new Map();
const helper = path.join(profile, "LmWindow.exe");
// Each holder owns one browser profile. A slow Edge shutdown cannot reclaim a new login.
const runDirectory = path.join(profile, "run-" + crypto.randomUUID());
const edgeProfile = path.join(runDirectory, "edge");
const headlessFixture = site.startsWith("http://127.0.0.1:") && process.env.LM_FIXTURE_HEADLESS === "1";
let peer, browser, ready = false, visible = true, closing = false, failure = "";
let lastLaunch = 0;
let sawLoginProcess = false;
const disconnected = () => ({error:"authrequired", message:"Run lm login to connect."});
function control(op) {
  if (!browser) return {count:0, visible:false, processes:0};
  const output = execFileSync(helper,[edgeProfile,op],{windowsHide:true,encoding:"utf8",timeout:5000});
  const [count,n,processes] = output.trim().split(" ").map(Number);
  return {count,visible:n>0,processes};
}
function status() {
  return {connected:ready, stage:ready?"connected":visible?"login_pending":"login_required",
    windowVisible:visible, extensionConnected:peer?.readyState===WebSocket.OPEN, ...(failure && {message:failure})};
}
let hiding = false;
async function hideLogin() {
  if (hiding || closing) return;
  hiding = true;
  try {
    let hiddenSince = 0;
    for (let i=0;i<12;i++) {
      const windows=control("hide");
      if ((windows.count || (headlessFixture && windows.processes)) && !windows.visible) {
        if (!hiddenSince) hiddenSince = Date.now();
        if (Date.now() - hiddenSince >= 500) { visible=false; ready=true; failure=""; return; }
      } else hiddenSince = 0;
      await delay(150);
      if (closing) return;
    }
    failure="The school page is signed in, but the dedicated window could not be hidden.";
  } catch { failure="Windows could not hide the dedicated login window."; }
  finally { hiding = false; }
}
function ask(op) {
  if (peer?.readyState!==WebSocket.OPEN) return Promise.resolve({error:"bridge_offline",message:"The dedicated Edge extension is disconnected."});
  const id=crypto.randomUUID();
  return new Promise(resolve=>{
    const timer=setTimeout(()=>finish({error:"timeout",message:"No answer from the school page."}),35000);
    function finish(result) { clearTimeout(timer);pending.delete(id);resolve(result); }
    pending.set(id,finish);
    peer.send(JSON.stringify({id,op}),error=>{if(error) finish({error:"bridge_offline",message:"Edge disconnected."});});
  });
}
function launch() {
  const edge = [process.env["ProgramFiles(x86)"],process.env.ProgramFiles,process.env.LOCALAPPDATA]
    .filter(Boolean).map(dir=>path.join(dir,"Microsoft/Edge/Application/msedge.exe")).find(p=>fs.existsSync(p));
  if (!edge) throw new Error("Microsoft Edge was not found.");
  const compiler=path.join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/csc.exe");
  const source=path.join(here,"Window.cs");
  if (!fs.existsSync(helper) || fs.statSync(helper).mtimeMs<fs.statSync(source).mtimeMs)
    execFileSync(compiler,["/nologo","/target:exe","/optimize+","/r:System.Management.dll","/out:"+helper,source],{windowsHide:true,timeout:20000});
  const ext=path.join(runDirectory,"extension");
  fs.mkdirSync(ext,{recursive:true});
  const pattern=new URL(site).protocol+"//"+new URL(site).hostname+"/*";
  const manifest={manifest_version:3,name:"Learning Mall background courses",version:"0.1.0",
    permissions:["offscreen"],host_permissions:[pattern],background:{service_worker:"worker.js"},
    content_scripts:[{matches:[pattern],js:["query.js"],run_at:"document_idle"}]};
  fs.writeFileSync(path.join(ext,"manifest.json"),JSON.stringify(manifest));
  fs.copyFileSync(path.join(here,"worker.js"),path.join(ext,"worker.js"));
  const shared=fs.readFileSync(path.join(here,"../core/moodle-reader.cjs"),"utf8");
  fs.writeFileSync(path.join(ext,"reader.js"),shared);
  fs.copyFileSync(path.join(here,"offscreen.js"),path.join(ext,"offscreen.js"));
  fs.writeFileSync(path.join(ext,"offscreen.html"),'<!doctype html><script src="reader.js"></script><script src="offscreen.js"></script>');
  const script=fs.readFileSync(path.join(here,"query.js"),"utf8");
  fs.writeFileSync(path.join(ext,"query.js"),"if(location.origin==="+JSON.stringify(site)+"){\n"+script+"\n}");
  fs.writeFileSync(path.join(ext,"connection.json"),JSON.stringify({site,pattern,socket:"ws://127.0.0.1:"+server.address().port+bridgePath}));
  // A normal browser with its own profile. Only the explicit login operation reaches here.
  lastLaunch = Date.now();
  sawLoginProcess = false;
  visible = true;
  failure = "";
  browser=spawn(edge,["--user-data-dir="+edgeProfile,"--load-extension="+ext,
    "--no-first-run","--no-default-browser-check","--disable-background-mode",...(headlessFixture ? ["--headless=new"] : []),"--app="+site+"/my/"],{stdio:"ignore"});
  browser.on("error",()=>{failure="Windows could not launch Microsoft Edge.";browser=null;});
  browser.on("exit",(code)=>{if(process.env.LM_DEBUG)console.error("Edge launcher exited",code);});
}
async function dispatch(op) {
  if (op==="close") {
    closing = true;
    let cleanupPending = false;
    try {
      if (headlessFixture && browser) control("stop-headless");
      else if (browser) control("close");
      for (let i = 0; i < 10 && control("inspect").processes; i++) await delay(150);
      cleanupPending = control("inspect").processes > 0;
      if (!cleanupPending && path.dirname(runDirectory) === profile && /^run-[0-9a-f-]{36}$/.test(path.basename(runDirectory)))
        fs.rmSync(runDirectory, {recursive:true, force:true});
    } catch { cleanupPending = true; }
    clearInterval(heartbeat);
    peer?.terminate();
    bridge.close();
    server.close();
    if (loadEndpoint()?.key === key) fs.rmSync(endpointFile, {force:true});
    await new Promise(resolve => lock.close(resolve));
    browser?.unref();
    return {connected:false,stage:"stopped", ...(cleanupPending && {message:"Local service stopped. Edge profile cleanup is pending."})};
  }
  if (ready && peer?.readyState!==WebSocket.OPEN && !control("inspect").processes) {
    ready=false; visible=false; browser=null;
  }
  if (ready) {
    const result=await ask(op==="login"?"status":op);
    if (result.error==="authrequired" || (op==="login" && result.error==="bridge_offline")) ready=false;
    if (ready) {
      if (control("inspect").visible) await hideLogin();
      if (result.connected) { visible=control("inspect").visible; return status(); }
      return result;
    }
  }
  if (op==="status") {
    if (failure) return {error:"login_failed",message:failure};
    if (browser && visible) {
      const windows=control("inspect");
      if (windows.processes) sawLoginProcess=true;
      else if (sawLoginProcess || Date.now()-lastLaunch>6000) {
        browser=null; visible=false;
        return {error:"login_cancelled",message:"学校登录窗口已关闭。"};
      }
    }
    return status();
  }
  if (op!=="login") return disconnected();
  if (!browser || (Date.now()-lastLaunch>5000 && control("inspect").processes===0)) launch();
  else if (!visible) {
    if (!headlessFixture) control("show");
    visible=true;
    peer?.send(JSON.stringify({op:"relogin"}));
  }
  return {...status(),message: failure || "请在专用 Edge 窗口完成学校登录，成功后它会自动收起。"};
}
const server=http.createServer(async(req,res)=>{
  const op=req.url.slice(1);
  if (closing || req.method!=="POST" || req.headers.origin || req.headers.authorization!=="Bearer "+key ||
      !(["login","status","courses","close"].includes(op) || /^attachments\/[1-9]\d*(?:\/[a-f0-9]{64})?$/.test(op))) return res.writeHead(403).end();
  try {
    const result=await dispatch(op);
    res.writeHead(200,{"Content-Type":"application/json; charset=utf-8"}).end(JSON.stringify(result));
  } catch(error){ res.writeHead(200).end(JSON.stringify({error:"host_failed",message:error.message})); }
});
server.on("upgrade",(req,socket,head)=>{
  if(req.url!==bridgePath || !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin||"") || closing) return socket.destroy();
  bridge.handleUpgrade(req,socket,head,ws=>{
    peer?.terminate();peer=ws;
    ws.on("error",()=>ws.terminate());
    ws.on("message",raw=>{
      let data;try { data=JSON.parse(raw); } catch { return; }
      if(data.event==="connected") void hideLogin();
      else if(data.id && data.result) pending.get(data.id)?.(data.result);
    });
    ws.on("close",()=>{if(peer===ws){peer=null;for(const finish of pending.values())finish({error:"bridge_offline",message:"Edge disconnected."});}});
  });
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const temp=endpointFile+"."+process.pid;
fs.writeFileSync(temp,JSON.stringify({port:server.address().port,key}),{mode:0o600});
fs.renameSync(temp,endpointFile);
const heartbeat=setInterval(()=>{if(peer?.readyState===WebSocket.OPEN)peer.send(JSON.stringify({op:"ping"}));},20000);
