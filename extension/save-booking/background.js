const DEFAULT_ORIGIN = "https://www.whitegloveitineraries.com";

async function siteOrigin() {
  const stored = await chrome.storage.local.get(["wgiOrigin", "wgiOriginChosen"]);
  if (typeof stored.wgiOrigin === "string" && /^https:\/\//.test(stored.wgiOrigin)) return stored.wgiOrigin;
  return DEFAULT_ORIGIN;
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
  const stored = await chrome.storage.local.get("wgiOriginChosen");
  let origin = await siteOrigin();
  try {
    const tabOrigin = tab.url ? new URL(tab.url).origin : "";
    if (!stored.wgiOriginChosen && /^https:\/\/([a-z0-9-]+\.)*(whitegloveitineraries\.com|workers\.dev)$/i.test(tabOrigin)) origin = tabOrigin;
  } catch (e) { /* keep stored origin */ }
  await chrome.tabs.create({ url: origin + "/save-booking#quickadd=" + encodeURIComponent(text) });
});
