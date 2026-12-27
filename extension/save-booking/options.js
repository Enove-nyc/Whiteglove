const select = document.getElementById("origin");
const custom = document.getElementById("custom");
const status = document.getElementById("status");

chrome.storage.local.get("wgiOrigin").then((stored) => {
  const origin = typeof stored.wgiOrigin === "string" ? stored.wgiOrigin : "https://www.whitegloveitineraries.com";
  if ([...select.options].some((option) => option.value === origin)) select.value = origin;
  else custom.value = origin;
});

document.getElementById("save").addEventListener("click", async () => {
  const typed = custom.value.trim().replace(/\/+$/, "");
  const origin = typed || select.value;
  if (!/^https:\/\/([a-z0-9-]+\.)*(whitegloveitineraries\.com|workers\.dev)$/i.test(origin)) {
    status.textContent = "Use a White Glove or preview workers.dev address.";
    return;
  }
  await chrome.storage.local.set({ wgiOrigin: origin, wgiOriginChosen: true });
  status.textContent = "Saved.";
});
