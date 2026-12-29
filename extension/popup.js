const ORIGIN = "https://www.whitegloveitineraries.com";

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs[0] || {};
  const title = document.getElementById("page-title");
  if (title) title.textContent = tab.title || tab.url || "";
  document.getElementById("open-save").addEventListener("click", () => {
    const url = new URL(ORIGIN + "/save");
    if (tab.url) url.searchParams.set("url", tab.url);
    if (tab.title) url.searchParams.set("title", tab.title);
    chrome.windows.create({ url: url.toString(), type: "popup", width: 480, height: 720 });
  });
});
