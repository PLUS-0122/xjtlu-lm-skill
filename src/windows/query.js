if (!location.pathname.includes("/login/") && document.querySelector("#user-menu-toggle"))
  chrome.runtime.sendMessage("dashboard").catch(() => {});
