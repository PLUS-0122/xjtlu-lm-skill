import { DOMParser } from "linkedom";

const loginPath = "/login/index.php";
const needsSSO = () => Object.assign(new Error("学校要求通过网页登录或额外验证。请完成学校认证后，在本机使用 lm login --session。"), {code:"authrequired"});

// Implements only Moodle's native login form. A separate identity provider
// controls its own credentials and any additional verification.
export async function nativeLogin(site, credentials) {
  let cookie;
  async function request(url, options = {}) {
    const headers = cookie ? {Cookie:"MoodleSession=" + cookie} : {};
    const response = await fetch(url, {...options, headers, redirect:"manual", signal:AbortSignal.timeout(30000)});
    for (const line of response.headers.getSetCookie()) {
      if (line.startsWith("MoodleSession=")) cookie = line.match(/^MoodleSession=([a-zA-Z0-9,_-]{1,256})(?:;|$)/)?.[1];
    }
    return response;
  }
  const loginURL = new URL(loginPath, site);
  const page = await request(loginURL);
  if (page.status >= 300 && page.status < 400) throw needsSSO();
  if (!page.ok) throw new Error("学校登录页返回 HTTP " + page.status);
  const doc = new DOMParser().parseFromString(await page.text(), "text/html");
  const form = [...doc.querySelectorAll("form")].find(node => {
    const action = new URL(node.getAttribute("action") || loginPath, loginURL);
    return action.href === loginURL.href && node.getAttribute("method")?.toLowerCase() === "post" &&
      node.querySelector('input[name="username"]') && node.querySelector('input[type="password"][name="password"]');
  });
  if (!form || form.querySelector('[name*="captcha"], .g-recaptcha, iframe')) throw needsSSO();
  const data = new URLSearchParams();
  for (const input of form.querySelectorAll('input[type="hidden"][name]')) {
    data.set(input.getAttribute("name"), input.getAttribute("value") || "");
  }
  const {username, password} = await credentials();
  data.set("username", username);
  data.set("password", password);
  let response = await request(loginURL, {method:"POST", body:data});
  for (let i = 0; i < 5 && response.status >= 300 && response.status < 400; i++) {
    const destination = new URL(response.headers.get("location") || loginPath, response.url);
    if (destination.origin !== site || ![loginPath, "/", "/my/", "/my/index.php"].includes(destination.pathname)) throw needsSSO();
    await response.body?.cancel();
    response = await request(destination);
  }
  await response.body?.cancel();
  if (!response.ok || !cookie) throw needsSSO();
  // The caller checks the authenticated dashboard before persisting anything.
  return cookie;
}
