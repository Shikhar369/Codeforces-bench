document.addEventListener("DOMContentLoaded", async () => {
  const cachedEl = document.getElementById("cached-count");
  const customEl = document.getElementById("custom-count");
  const msgEl = document.getElementById("status-msg");
  const themeBtn = document.getElementById("toggle-theme");

  let currentTheme = "light";

  function applyTheme(t) {
    currentTheme = t;
    document.body.classList.toggle("dark", t === "dark");
    themeBtn.textContent = t === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
  }

  async function refreshStats() {
    const res = await chrome.runtime.sendMessage({ type: "CFB_GET_STATS" });
    if (res && res.ok) {
      cachedEl.textContent = String(res.cachedUsers);
      customEl.textContent = String(res.customHandles);
      applyTheme(res.theme || "light");
    }
  }

  await refreshStats();

  document.getElementById("open-friends").addEventListener("click", () => {
    chrome.tabs.create({ url: "https://codeforces.com/friends" });
  });

  themeBtn.addEventListener("click", async () => {
    const next = currentTheme === "dark" ? "light" : "dark";
    await chrome.storage.local.set({ cfb_theme: next });
    applyTheme(next);
    const tabs = await chrome.tabs.query({ url: "https://*.codeforces.com/friends*" });
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, { type: "CFB_EXTERNAL_THEME", theme: next }).catch(() => {});
    }
    msgEl.textContent = `Switched to ${next} theme.`;
  });

  document.getElementById("clear-cache").addEventListener("click", async () => {
    const res = await chrome.runtime.sendMessage({ type: "CFB_CLEAR_CACHE" });
    if (res && res.ok) {
      msgEl.textContent = `Cleared ${res.removed} cached records.`;
      await refreshStats();
    }
  });
});
