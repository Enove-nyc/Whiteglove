// Remember the White Glove site this extension was loaded beside, so Save a booking opens that host.
try {
  chrome.runtime.sendMessage({ type: "wgi-origin", origin: location.origin });
} catch (e) { /* extension unavailable */ }
