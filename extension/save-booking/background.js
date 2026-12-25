const DEFAULT_ORIGIN = "https://www.whitegloveitineraries.com";

async function siteOrigin() {
  const stored = await chrome.storage.local.get("wgiOrigin");
  return typeof stored.wgiOrigin === "string" && /^https:\/\//.test(stored.wgiOrigin) ? stored.wgiOrigin : DEFAULT_ORIGIN;
}

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === "wgi-origin" && typeof message.origin === "string" && /^https:\/\//.test(message.origin)) {
    void chrome.storage.local.set({ wgiOrigin: message.origin });
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => (document.title || "") + "\n" + location.href + "\n" + (document.body?.innerText || "").slice(0, 1200),
  });
  const text = typeof result === "string" ? result : "";
  const origin = await siteOrigin();
  await chrome.tabs.create({ url: origin + "/save-booking#quickadd=" + encodeURIComponent(text) });
});
