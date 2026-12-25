chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => (document.title || "") + "\n" + location.href + "\n" + (document.body?.innerText || "").slice(0, 1200),
  });
  const text = typeof result === "string" ? result : "";
  await chrome.tabs.create({ url: "https://www.whitegloveitineraries.com/save-booking#quickadd=" + encodeURIComponent(text) });
});
