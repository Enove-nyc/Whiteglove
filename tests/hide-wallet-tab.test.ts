import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FamilyTripShell } from "@/components/companion/FamilyTripShell";

function guestView(hideWallet: boolean) {
  return renderToStaticMarkup(createElement(FamilyTripShell, {
    screen: "home",
    tripTitle: "QA preview: Lake Como",
    dates: "June 13 – 20, 2027",
    preview: false,
    offline: false,
    unread: false,
    updates: false,
    go: () => {},
    back: () => {},
    hideWallet,
    children: createElement("p", null, "Trip"),
  }));
}

describe("hideWallet guest view", () => {
  it("renders no Wallet tab for a hidden guest", () => {
    const html = guestView(true);
    assert.match(html, /data-testid="trip-tab-bar"/);
    assert.doesNotMatch(html, />Wallet</);
    assert.match(html, />Trip</);
    assert.match(html, />Messages</);
    assert.match(html, />You</);
  });

  it("keeps the Wallet tab when the wallet is not hidden", () => {
    const html = guestView(false);
    assert.match(html, />Wallet</);
  });
});
