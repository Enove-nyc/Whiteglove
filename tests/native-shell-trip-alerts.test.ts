import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NATIVE_SHELL_TRIP_ALERTS_BODY,
  NATIVE_SHELL_TRIP_ALERTS_HEADING,
  NATIVE_SHELL_TRIP_ALERTS_PILL,
} from "@/lib/native-shell";
import { HideInNativeShellView, NativeShellTripAlertsCard, NativeShellTripAlertsCardView } from "@/components/NativeShell";

const read = (p: string) => readFileSync(p, "utf8");

const optIn = createElement("div", { className: "notify-control" }, "Notify me about changes");

describe("Updates tab in the native shell: coming-soon card, no web-push opt-in", () => {
  it("renders the Trip alerts card with the approved-pending copy and a disabled Coming soon pill", () => {
    const html = renderToStaticMarkup(createElement(NativeShellTripAlertsCardView, { shell: true }));
    assert.match(html, /<h2[^>]*>Trip alerts<\/h2>/);
    assert.ok(html.includes(NATIVE_SHELL_TRIP_ALERTS_HEADING));
    assert.ok(html.includes(NATIVE_SHELL_TRIP_ALERTS_BODY));
    assert.equal(NATIVE_SHELL_TRIP_ALERTS_HEADING, "Trip alerts");
    assert.equal(
      NATIVE_SHELL_TRIP_ALERTS_BODY,
      "Phone alerts for flight and schedule changes are coming soon in the next app update. Until then, check this Updates tab for the latest.",
    );
    assert.equal(NATIVE_SHELL_TRIP_ALERTS_PILL, "Coming soon");
    assert.match(html, /aria-disabled="true"/);
    assert.match(html, /aria-label="Phone alerts coming soon"/);
    assert.match(html, />Coming soon<\/span>/);
    // Not a toggle or a button that does anything.
    assert.doesNotMatch(html, /<button/);
    assert.doesNotMatch(html, /role="(switch|button|checkbox)"/);
    assert.doesNotMatch(html, /type="checkbox"|role="switch"/);
  });

  it("hides the web-push opt-in in the shell", () => {
    assert.equal(renderToStaticMarkup(createElement(HideInNativeShellView, { shell: true, children: optIn })), "");
  });
});

describe("Updates tab in a normal browser: web-push opt-in unchanged, no card", () => {
  it("does not render the Trip alerts card", () => {
    assert.equal(renderToStaticMarkup(createElement(NativeShellTripAlertsCardView, { shell: false })), "");
    // Server snapshot of the live component is also empty (cache-safe).
    assert.equal(renderToStaticMarkup(createElement(NativeShellTripAlertsCard)), "");
  });

  it("still renders the web-push opt-in", () => {
    const html = renderToStaticMarkup(createElement(HideInNativeShellView, { shell: false, children: optIn }));
    assert.match(html, /Notify me about changes/);
  });
});

describe("the Updates tab is wired to those views", () => {
  it("CompanionApp shows the card and wraps the opt-in so the shell hides it", () => {
    const app = read("components/companion/CompanionApp.tsx");
    const alerts = app.slice(app.indexOf("const alertsScreen"), app.indexOf("const alertsScreen") + 2500);
    assert.match(alerts, /<NativeShellTripAlertsCard \/>/);
    assert.match(alerts, /<HideInNativeShell>[\s\S]*<NotifyControl[\s\S]*<\/HideInNativeShell>/);
    // The "push notifications are available" line is also hidden in the shell.
    assert.match(alerts, /<HideInNativeShell>[\s\S]*Push notifications are available[\s\S]*<\/HideInNativeShell>/);
  });

  it("does not vary cached HTML by user agent", () => {
    assert.doesNotMatch(read("components/companion/CompanionApp.tsx"), /headers\(|user-agent/i);
    assert.match(read("components/NativeShell.tsx"), /useSyncExternalStore/);
  });
});
