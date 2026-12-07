import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import vm from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  isNativeShellUserAgent,
  NATIVE_SHELL_SCRIPT,
  NATIVE_SHELL_SITE_URL,
  NATIVE_SHELL_UA_TOKEN,
} from "@/lib/native-shell";
import NativeShellSiteLink, { HideInNativeShellView, NativeShellSiteLinkView } from "@/components/NativeShell";

const SHELL_102 = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36 WhiteGloveItineraries/1.0.2 (family; beta)";
const SHELL_110 = "Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 WhiteGloveItineraries/1.1.0 (family)";
const CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";

const read = (p: string) => readFileSync(p, "utf8");

describe("native shell detection", () => {
  it("matches the WhiteGloveItineraries/ prefix whatever the version or flavor", () => {
    assert.equal(NATIVE_SHELL_UA_TOKEN, "WhiteGloveItineraries/");
    assert.equal(isNativeShellUserAgent(SHELL_102), true);
    assert.equal(isNativeShellUserAgent(SHELL_110), true);
    assert.equal(isNativeShellUserAgent("WhiteGloveItineraries/9.9.9"), true);
  });
  it("does not match ordinary browsers or look-alikes", () => {
    assert.equal(isNativeShellUserAgent(CHROME), false);
    assert.equal(isNativeShellUserAgent("Mozilla/5.0 Safari/605 WhiteGloveItineraries"), false);
    assert.equal(isNativeShellUserAgent(""), false);
    assert.equal(isNativeShellUserAgent(null), false);
    assert.equal(isNativeShellUserAgent(undefined), false);
  });
  it("the inline script flags <html> only for the shell, using the same token", () => {
    assert.ok(NATIVE_SHELL_SCRIPT.includes(`"${NATIVE_SHELL_UA_TOKEN}"`));
    for (const [ua, expected] of [[SHELL_102, "1"], [SHELL_110, "1"], [CHROME, undefined]] as const) {
      const attrs: Record<string, string> = {};
      vm.runInNewContext(NATIVE_SHELL_SCRIPT, {
        navigator: { userAgent: ua },
        document: { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } },
      });
      assert.equal(attrs["data-wg-native-shell"], expected);
    }
  });
  it("the script is the same bytes for everyone and mounted in the root layout", () => {
    const layout = read("app/layout.tsx");
    assert.match(layout, /dangerouslySetInnerHTML=\{\{ __html: NATIVE_SHELL_SCRIPT \}\}/);
    // The script sets an attribute on <html> before hydration, so <html> must tolerate it.
    assert.match(layout.slice(layout.indexOf("<html"), layout.indexOf("<body")), /\n\s+suppressHydrationWarning\n/);
    // The server never reads the user agent to decide this.
    assert.doesNotMatch(read("components/NativeShell.tsx"), /headers\(|user-agent/i);
    assert.doesNotMatch(layout, /WhiteGloveItineraries|isNativeShellUserAgent/);
  });
});

describe("shell mode: booking hidden, one link back to the bare domain", () => {
  const entry = createElement("a", { href: "/itinerary" }, "Start an itinerary");

  it("renders nothing for a hidden booking entry point", () => {
    assert.equal(renderToStaticMarkup(createElement(HideInNativeShellView, { shell: true, children: entry })), "");
  });
  it("renders the single link back to https://whitegloveitineraries.com/ (no www)", () => {
    const html = renderToStaticMarkup(createElement(NativeShellSiteLinkView, { shell: true }));
    assert.match(html, /href="https:\/\/whitegloveitineraries\.com\/"/);
    // The visible text, exactly, with the link on "Book on our site".
    assert.equal(html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(), "Need something else? Book on our site");
    assert.match(html, /<a href="https:\/\/whitegloveitineraries\.com\/"[^>]*>Book on our site<\/a>/);
    assert.doesNotMatch(html, /www\./);
    assert.doesNotMatch(html, /target=/);
    assert.equal((html.match(/<a /g) ?? []).length, 1);
  });
  it("no www link is rendered in shell mode", () => {
    const html = renderToStaticMarkup(
      createElement("div", null,
        createElement(HideInNativeShellView, { shell: true, children: createElement("a", { href: "https://www.whitegloveitineraries.com/flights" }, "Flights") }),
        createElement(NativeShellSiteLinkView, { shell: true })),
    );
    assert.doesNotMatch(html, /www\.whitegloveitineraries\.com/);
    assert.equal(new URL(NATIVE_SHELL_SITE_URL).hostname, "whitegloveitineraries.com");
  });
  it("CSS hides the guarded entry points, and the website header and footer, in the shell", () => {
    const css = read("app/globals.css");
    assert.match(css, /html\[data-wg-native-shell\] \.wg-shell-hide,[\s\S]*?display: none !important;/);
    assert.match(css, /html\[data-wg-native-shell\] \.wg-web-chrome/);
  });
  it("the server-rendered link-back is absent from the HTML everyone receives", () => {
    // SSR uses the server snapshot (not the shell), so cached HTML carries no link-back.
    assert.equal(renderToStaticMarkup(createElement(NativeShellSiteLink)), "");
  });
});

describe("normal browser: the website is unchanged", () => {
  it("shows booking entry points exactly as before and no link-back", () => {
    const entry = createElement("a", { href: "/itinerary" }, "Start an itinerary");
    const html = renderToStaticMarkup(createElement(HideInNativeShellView, { shell: false, children: entry }));
    assert.match(html, /<a href="\/itinerary">Start an itinerary<\/a>/);
    assert.equal(renderToStaticMarkup(createElement(NativeShellSiteLinkView, { shell: false })), "");
  });
  it("the CSS rules are scoped to the attribute, which a normal browser never gets", () => {
    const css = read("app/globals.css");
    const block = css.slice(css.indexOf("html[data-wg-native-shell] .wg-shell-hide"));
    for (const selector of block.split("{")[0].split(",")) assert.match(selector.trim(), /^html\[data-wg-native-shell\]/);
  });
});

describe("the app routes wire it in", () => {
  it("/app hides the planner link and Play link, and shows the link-back", () => {
    const page = read("app/app/page.tsx");
    assert.match(page, /<HideInNativeShell><Link href="\/itinerary"/);
    assert.match(page, /<HideInNativeShell><a href="https:\/\/play\.google\.com/);
    assert.match(page, /<NativeShellSiteLink \/>/);
  });
  it("the trip app (/i/{code}/app, /t/{id}/app) carries the link-back in Account and in the plain support list", () => {
    assert.match(read("components/companion/FamilyTripShell.tsx"), /<NativeShellSiteLink \/>/);
    assert.match(read("components/companion/CompanionApp.tsx"), /<NativeShellSiteLink \/>/);
  });
  it("the link-back sits below Help and about and above Sign out on the Account screen, not in the tab bar", () => {
    const f = read("components/companion/FamilyTripShell.tsx");
    const help = f.indexOf("Help and about");
    const link = f.indexOf("<NativeShellSiteLink />");
    const signOut = f.indexOf("{signedIn ? <AppSignOut />");
    assert.ok(help > 0 && help < link && link < signOut);
    assert.ok(f.split("<NativeShellSiteLink />").length === 2, "exactly one link-back in FamilyTripShell");
  });
  it("payment, balance and checkout are gated on the shell in every place they appear", () => {
    const c = read("components/companion/CompanionApp.tsx");
    assert.match(c, /const nativeShell = useIsNativeShell\(\);/);
    assert.match(c, /trip\.payment && trip\.payment\.remainingCents > 0 && !nativeShell && \(\s*<div style=\{\{ margin: "14px 14px 0"/); // Balance due / Pay now
    assert.match(c, /\{trip\.payment && !nativeShell && \(\s*<button\s*onClick=\{\(\) => go\("pay"\)\}/); // wallet row
    assert.match(c, /const payScreen = trip\.payment && !nativeShell \?/); // PayScreen / PaymentCheckout
    assert.match(c, /trip\.payment && !nativeShell && trip\.payment\.remainingCents > 0 \? <button type="button" onClick=\{\(\) => go\("pay"\)\}/); // View trip balance
    assert.match(c, /st\.screen === "pay" && nativeShell/); // a restored or stale "pay" screen shows the itinerary
    assert.match(c, /screen === "pay" && isNativeShellUserAgent\(navigator\.userAgent\)/);
    // Every go("pay") call sits behind one of those guards.
    assert.equal((c.match(/go\("pay"\)/g) ?? []).length, 3);
  });
  it("Manage your account, Edit shared plans and the planner link on /account are hidden in the shell; Complete traveler details stays in the app (it needs the app's sign-in)", () => {
    const c = read("components/companion/CompanionApp.tsx");
    assert.match(c, /travelerInvite && !nativeShell && <Link[^>]*href="\/account"/);
    assert.match(c, /coOrganizerEditHref&&!nativeShell&&<Link/);
    assert.match(c, /detailsHref&&<Link href=\{detailsHref\}/); // assigned traveler form needs the signed-in session, which only the WebView has
    assert.match(read("app/account/page.tsx"), /<HideInNativeShell>\s*<p[^>]*>\s*To hand a client their own trip[\s\S]*?<\/HideInNativeShell>/);
  });
  it("the in-trip utilities are untouched: find, maps, calendar, chat, wallet", () => {
    const f = read("components/companion/FamilyTripShell.tsx");
    assert.match(f, /Find anything in this trip/);
    assert.match(f, /Download trip calendar/);
    assert.doesNotMatch(f, /HideInNativeShell/);
    assert.match(read("app/app/page.tsx"), /href="\/login\?next=%2Fapp%3Fenter%3D1"/); // sign-in stays on www, in the WebView
  });
  it("no app-route file links to www.whitegloveitineraries.com", () => {
    for (const f of ["app/app/page.tsx", "app/app/settings/page.tsx", "app/i/[shareId]/app/page.tsx", "app/t/[shareId]/app/page.tsx",
      "components/companion/FamilyTripShell.tsx", "components/companion/CompanionApp.tsx", "components/companion/AppCodeEntry.tsx",
      "components/NativeShell.tsx", "lib/native-shell.ts"]) {
      assert.doesNotMatch(read(f), /https?:\/\/www\.whitegloveitineraries\.com/, f);
    }
  });
  it("no booking or partner links exist in the companion components", () => {
    for (const f of ["components/companion/FamilyTripShell.tsx", "components/companion/CompanionApp.tsx", "app/app/page.tsx"]) {
      assert.doesNotMatch(read(f), /kayak|booking\.com|travelpayouts|stay22|duffel\.com|href="\/(?:flights|hotels|stays|book|find|compare)/i, f);
    }
  });
  it("AppShellFlag uses the shared helper", () => {
    assert.match(read("components/AppShellFlag.tsx"), /isNativeShellUserAgent\(nav\.userAgent\)/);
  });
});
