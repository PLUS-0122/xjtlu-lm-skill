// Loaded as a classic content script in Edge and a CommonJS module in Node.
function createMoodleReader({ fetch, DOMParser, location }) {
  const attachmentOperation = /^attachments\/([1-9]\d*)(?:\/([a-f0-9]{64}))?$/;
  const maxAttachmentSize = 12 * 1024 * 1024;

  function needsLogin(response) {
    return response.type === "opaqueredirect" || response.status === 401 || (response.status >= 300 && response.status < 400);
  }

  async function assignmentAttachments(match, options) {
    const page = await fetch("/mod/assign/view.php?id=" + match[1], options);
    const authError = {error:"authrequired", message:"School login required. No window was opened."};
    if (needsLogin(page)) return authError;
    if (!page.ok) throw new Error("Assignment page returned HTTP " + page.status);
    const doc = new DOMParser().parseFromString(await page.text(), "text/html");
    if (doc.querySelector("body#page-login-index")) return authError;
    if (!doc.querySelector("body#page-mod-assign-view")) throw new Error("The school did not return the assignment page.");
    const files = new Map();
    for (const link of doc.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href");
      const base = page.url || location.origin + "/mod/assign/view.php?id=" + match[1];
      if (!URL.canParse(href, base)) continue;
      const url = new URL(href, base);
      if (url.origin !== location.origin || !/^\/pluginfile\.php\/\d+\/mod_assign\/introattachment\/\d+\/.+/.test(url.pathname)) continue;
      if (files.has(url.pathname)) continue;
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url.pathname));
      const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      const name = decodeURIComponent(url.pathname.split("/").pop());
      files.set(url.pathname, {id, name});
    }
    if (!match[2]) return {files: Array.from(files.values())};
    const selected = [...files].find(([, file]) => file.id === match[2]);
    if (!selected) throw new Error("This attachment is no longer listed on the assignment page.");
    const [pathname, file] = selected;
    const response = await fetch(pathname + "?forcedownload=1", options);
    if (needsLogin(response)) return authError;
    if (!response.ok || !response.body || /text\/html/i.test(response.headers.get("content-type") || "")) throw new Error("The school did not return the requested file.");
    const reader = response.body.getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxAttachmentSize) {
        await reader.cancel();
        throw new Error("Attachment exceeds the 12 MiB transfer limit.");
      }
      for (let offset = 0; offset < value.length; offset += 16384)
        parts.push(String.fromCharCode(...value.subarray(offset, offset + 16384)));
    }
    return {id:file.id, name:file.name, size, base64:btoa(parts.join(""))};
  }

  async function queryMoodle(operation) {
    const loginRequired = () => ({ error: "authrequired", message: "The school session has expired. Run lm login." });
    const fetchOptions = { credentials: "same-origin", mode: "same-origin", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(30000) };
    try {
      const attachment = attachmentOperation.exec(operation);
      if (attachment) return await assignmentAttachments(attachment, fetchOptions);
      const response = await fetch("/my/", fetchOptions);
      if (needsLogin(response)) return loginRequired();
      if (!response.ok) throw new Error("School dashboard returned HTTP " + response.status);
      const html = await response.text();
      const dashboard = new DOMParser().parseFromString(html, "text/html");
      if (!dashboard.querySelector("#user-menu-toggle") || dashboard.querySelector("body#page-login-index")) return loginRequired();
      if (operation === "status") return { connected: true, stage: "connected" };
      const key = html.match(/["']sesskey["']\s*:\s*["']([^"']+)["']/)?.[1] || dashboard.querySelector('input[name="sesskey"]')?.getAttribute("value");
      if (!key) throw new Error("The dashboard did not expose the course request key.");
      const method = "core_course_get_enrolled_courses_by_timeline_classification";
      const url = "/lib/ajax/service.php?" + new URLSearchParams({ sesskey: key, info: method });
      const courses = new Map();
      let offset = 0;
      for (let page = 0; page < 100; page++) {
        const record = { index: 0, methodname: method, args: { classification: "all", limit: 100, offset, sort: "fullname ASC" } };
        const response = await fetch(url, { ...fetchOptions, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([record]) });
        if (needsLogin(response)) return loginRequired();
        if (!response.ok) throw new Error("School course list returned HTTP " + response.status);
        const [entry] = await response.json();
        if (["invalidsesskey", "requirelogin", "servicerequireslogin"].includes(entry?.exception?.errorcode)) return loginRequired();
        const data = entry?.data;
        if (entry?.error || !Array.isArray(data?.courses)) throw new Error("The school did not return a course list.");
        for (const course of data.courses) courses.set(course.id, { id: course.id, name: course.fullname || course.shortname });
        const next = Number(data.nextoffset);
        if (!Number.isFinite(next) || next <= offset) return { courses: [...courses.values()], complete: true };
        offset = next;
      }
      return { courses: [...courses.values()], complete: false };
    } catch (error) { return { error: "query_failed", message: error.message }; }
  }

  return queryMoodle;
}

if (typeof module !== "undefined") module.exports = { createMoodleReader };
