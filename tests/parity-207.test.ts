/**
 * Website parity with app 2.0.6 / 2.0.7 in the trip companion:
 *  1. NAT-048 call-history rows in the chat (phone + length, red phone-off, declined), never drawn as a message
 *  2. NAT-049 voice-note bar with a trash icon and a send arrow, labeled in en / es / he
 *  3. the traveler's 4-tab bar floats as a rounded card with the safe area and clearance for the content
 *  4. Wallet: My travel documents first, one Add icon button, rounded cards
 *  5. the wording sweep: each swapped control keeps an aria-label and a title in en / es / he
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { callEntry, callLength, callRowModel } from "@/lib/trip-chat-call-entry";
import { CHAT_COPY, type CallLang } from "@/lib/trip-page-copy";
import { WALLET_COPY } from "@/lib/trip-wallet-copy";
import { TripChatCallRow } from "@/components/companion/TripChatCallRow";
import { TripLangContext } from "@/components/companion/trip-lang";
import PersonalTravelWallet from "@/components/companion/PersonalTravelWallet";
import { CALL_ENTRIES_HEADER } from "@/lib/trip-chat-call-entries-client";
import { wantsCallEntries } from "@/lib/trip-chat-call-entries";
import { isNearBottom } from "@/components/companion/useStickToBottom";
import { TAB_BAR_CLEARANCE } from "@/components/companion/FamilyTripShell";

const src = (p: string) => readFileSync(p, "utf8");
const LANGS: CallLang[] = ["en", "es", "he"];
const at = "2026-12-15T15:00:00.000Z";
const row = (text: string, extra: Record<string, unknown> = {}) => ({ id: "11111111-1111-4111-8111-111111111111", memberId: "m1", name: "Dina", at, channel: "general", kind: "call" as const, text, ...extra });
const html = (lang: CallLang, message: ReturnType<typeof row>) =>
  renderToStaticMarkup(createElement(TripLangContext.Provider, { value: lang }, createElement("ol", null, createElement(TripChatCallRow, { message }))));

describe("NAT-048: call-history rows in the website chat", () => {
  it("reads ended:<sec>, missed and declined the way the app does", () => {
    assert.deepEqual(callEntry({ kind: "call", text: "ended:42" }), { outcome: "ended", durationMs: 42000 });
    assert.deepEqual(callEntry({ kind: "call", text: "ended:3", durationMs: 125000 }), { outcome: "ended", durationMs: 125000 });
    assert.deepEqual(callEntry({ kind: "call", text: "missed" }), { outcome: "missed" });
    assert.deepEqual(callEntry({ kind: "call", text: "declined" }), { outcome: "declined" });
    assert.deepEqual(callEntry({ kind: "call", text: "ended:0" }), { outcome: "missed" });
    assert.deepEqual(callEntry({ kind: "call", text: "something odd" }), { outcome: "missed" });
    assert.equal(callEntry({ text: "ended:42" }), null, "a normal message is never a call row");
    assert.equal(callEntry({ kind: "image", text: "missed" }), null);
  });
  it("formats the length as m:ss, or h:mm:ss from an hour", () => {
    assert.equal(callLength(42_000), "0:42");
    assert.equal(callLength(125_000), "2:05");
    assert.equal(callLength(3_725_000), "1:02:05");
  });
  it("draws a phone and the length for a call that connected, with a spoken label in every language", () => {
    for (const lang of LANGS) {
      const out = html(lang, row("ended:125"));
      assert.match(out, /data-testid="call-entry"/);
      assert.match(out, /data-outcome="ended"/);
      assert.match(out, /<bdi dir="ltr"[\s\S]{0,220}?>2:05<\/bdi>/, lang);
      assert.match(out, new RegExp('aria-label="' + CHAT_COPY[lang].callLasted.replace("{time}", "2:05")), lang);
      assert.doesNotMatch(out, /text-red-700/, "a connected call is not red");
      assert.doesNotMatch(out, /M3 3l18 18/, "no slash on a connected call");
    }
  });
  it("draws a red phone-off icon, no length, for a missed call and for a declined call", () => {
    for (const lang of LANGS) {
      const missed = html(lang, row("missed"));
      assert.match(missed, /data-outcome="missed"/);
      assert.match(missed, /text-red-700/);
      assert.match(missed, /M3 3l18 18/);
      assert.doesNotMatch(missed, /call-entry-length/);
      assert.ok(missed.includes('aria-label="' + CHAT_COPY[lang].callMissed + ","), lang);
      const declined = html(lang, row("declined"));
      assert.match(declined, /data-outcome="declined"/);
      assert.match(declined, /text-red-700/);
      assert.ok(declined.includes('aria-label="' + CHAT_COPY[lang].callDeclined + ","), lang);
    }
  });
  it("never shows the raw text, and is never a message bubble", () => {
    for (const text of ["ended:42", "missed", "declined"]) {
      const out = html("en", row(text));
      assert.doesNotMatch(out, /ended:|>missed<|>declined</i);
      assert.doesNotMatch(out, /bg-\[#15204A\]|rounded-2xl|whitespace-pre-wrap/, "not a chat bubble");
    }
    assert.equal(callRowModel({ kind: "call", text: "ended:42" }, CHAT_COPY.en)?.label, "Call, 0:42");
    const he = callRowModel({ kind: "call", text: "ended:42" }, CHAT_COPY.he);
    assert.match(he!.label, /^שיחה, 0:42$/);
  });
  it("has all three languages for every call label", () => {
    for (const lang of LANGS) for (const k of ["callLasted", "callMissed", "callDeclined"] as const) assert.ok(CHAT_COPY[lang][k].length > 3, lang + k);
    assert.match(CHAT_COPY.he.callMissed, /[\u0590-\u05FF]/);
  });
  it("sends X-WGI-Call-Entries: 1 on every chat request that reads or posts the conversation, and not on the unread peek", () => {
    assert.deepEqual(CALL_ENTRIES_HEADER, { "X-WGI-Call-Entries": "1" });
    assert.equal(wantsCallEntries(new Headers(CALL_ENTRIES_HEADER)), true);
    const chat = src("components/companion/TripGroupChat.tsx");
    assert.equal((chat.match(/\.\.\.CALL_ENTRIES_HEADER/g) ?? []).length, 2, "legacy and family chat fetches");
    assert.match(src("components/companion/TripChatMedia.tsx"), /"X-WGI-Channel": channel, \.\.\.CALL_ENTRIES_HEADER/);
    const app = src("components/companion/CompanionApp.tsx");
    const peek = app.slice(app.indexOf('action: "peek"') - 300, app.indexOf('action: "peek"') + 60);
    assert.doesNotMatch(peek, /CALL_ENTRIES_HEADER|X-WGI-Call-Entries/, "a finished call must not light the unread dot");
    assert.equal((chat.match(/message\.kind === "call" \? <TripChatCallRow/g) ?? []).length, 2, "both message lists draw call rows");
  });
});

describe("NAT-049: the voice-note bar uses icons", () => {
  const media = src("components/companion/TripChatMedia.tsx");
  it("has a trash (discard) and a send arrow, each with an aria-label and a title", () => {
    assert.match(media, /data-testid="chat-voice-discard"[\s\S]{0,220}?aria-label=\{t\.discardVoice\}[\s\S]{0,220}?title=\{t\.discardVoice\}/);
    assert.match(media, /data-testid="chat-voice-send"[\s\S]{0,220}?aria-label=\{t\.sendVoice\}[\s\S]{0,220}?title=\{t\.sendVoice\}/);
    assert.match(media, /data-testid="chat-staged-remove"[\s\S]{0,220}?aria-label=\{staged\.kind === "image" \? t\.removePhoto : t\.discardVoice\}/);
    assert.match(media, /data-testid="chat-staged-send"/);
    assert.match(media, /name="trash"/);
    assert.match(media, /name="send" className="size-5 rtl:-scale-x-100"/, "the send arrow mirrors in Hebrew like the app's");
  });
  it("no longer shows the words Remove and Send on the voice or photo bar", () => {
    assert.doesNotMatch(media, />\{t\.remove\}</);
    assert.doesNotMatch(media, />\{sending \? t\.sending : note \? t\.retry : t\.send\}</);
  });
  it("keeps the stop-and-listen step, and the discard really throws the recording away", () => {
    assert.match(media, /data-testid="chat-stop" onClick=\{\(\) => finishRecording\("review"\)\}/);
    assert.match(media, /if \(how === "discard"\) \{ chunksRef\.current = \[\]; return; \}/);
    assert.match(media, /if \(how === "send"\) void sendRef\.current\(clip\)/);
  });
  it("is labeled in English, Spanish and Hebrew", () => {
    for (const k of ["discardVoice", "sendVoice", "removePhoto", "sendPhoto", "stopRecording", "recordingStatus"] as const) {
      const seen = new Set<string>();
      for (const lang of LANGS) { assert.ok(CHAT_COPY[lang][k].length > 2, lang + k); seen.add(CHAT_COPY[lang][k]); }
      assert.equal(seen.size, 3, k + " is translated, not copied");
      assert.match(CHAT_COPY.he[k], /[\u0590-\u05FF]/, k);
    }
    assert.match(CHAT_COPY.en.recordingStatus, /\{time\}.*\{max\}/);
  });
});

describe("the traveler's tab bar floats", () => {
  const shell = src("components/companion/FamilyTripShell.tsx");
  it("is a rounded card with side margins, a shadow and the safe area", () => {
    const nav = shell.slice(shell.indexOf('data-testid="trip-tab-bar"'), shell.indexOf('data-testid="trip-tab-bar"') + 900);
    assert.match(nav, /absolute inset-x-0 bottom-0/);
    assert.match(nav, /rounded-\[28px\]/);
    assert.match(nav, /shadow-\[/);
    assert.match(nav, /safe-area-inset-bottom/);
    assert.match(nav, /safe-area-inset-left/);
    assert.match(nav, /safe-area-inset-right/);
    assert.match(nav, /0\.75rem/, "12px side margin");
    assert.match(nav, /sm:px-4/, "16px from the small breakpoint up");
    assert.doesNotMatch(nav, /border-t /, "no full-width top rule any more");
  });
  it("keeps the labels and pads the content so nothing hides behind it", () => {
    assert.match(shell, /\{name\}\n?\s*<\/button>|<\/span>\{name\}|\{name\}<\/span>\n?\s*<\/button>/);
    assert.match(TAB_BAR_CLEARANCE, /safe-area-inset-bottom/);
    assert.match(shell, /\(hideTabs \? "" : " " \+ TAB_BAR_CLEARANCE\)/);
  });
  it("floats the companion's own bottom bar too", () => {
    const app = src("components/companion/CompanionApp.tsx");
    const nav = app.slice(app.indexOf('aria-label="Trip navigation"'), app.indexOf('aria-label="Trip navigation"') + 500);
    assert.match(nav, /borderRadius: 28/);
    assert.match(nav, /boxShadow/);
  });
});

describe("Wallet: My travel documents first, one Add icon", () => {
  const app = src("components/companion/CompanionApp.tsx");
  it("puts the card above the screen title and readiness cards", () => {
    const wallet = app.slice(app.indexOf("const walletScreen = ("));
    const personal = wallet.indexOf("<PersonalTravelWallet");
    assert.ok(personal > 0);
    assert.ok(personal < wallet.indexOf("{wc.title}"), "before the Travel documents banner");
    assert.ok(personal < wallet.indexOf("{wc.readiness}"), "before the readiness card");
    assert.equal((app.match(/<PersonalTravelWallet /g) ?? []).length, 1);
  });
  it("rounds the wallet cards all the way round", () => {
    const wallet = app.slice(app.indexOf("const walletScreen = ("), app.indexOf("const walletScreen = (") + 8000);
    assert.match(wallet, /rounded-3xl bg-\[#15204A\]/);
    assert.match(src("components/companion/OfflineReadinessCard.tsx"), /rounded-3xl border border-slate-200/);
    assert.match(wallet, /borderRadius: 24/);
    assert.match(src("components/companion/PersonalTravelWallet.tsx"), /rounded-3xl border border-stone-200/);
  });
  it("has one Add icon button with an aria-label and a title, and no Choose a file button", () => {
    for (const lang of LANGS) {
      const out = renderToStaticMarkup(createElement(TripLangContext.Provider, { value: lang }, createElement(PersonalTravelWallet, { tripKey: "sample:parity" })));
      const wc = WALLET_COPY[lang];
      assert.equal((out.match(/data-testid="wallet-choose-file"/g) ?? []).length, 1, lang);
      assert.ok(out.includes('aria-label="' + wc.addDoc + '"'), lang);
      assert.ok(out.includes('title="' + wc.addDoc + '"'), lang);
      assert.ok(out.includes(">" + wc.personal + "</h2>"), lang);
      assert.ok(!out.includes(">" + wc.chooseFile + "<"), "the word button is gone in " + lang);
      assert.match(out, /M12 5v14/, "a plus icon");
    }
    assert.equal(WALLET_COPY.en.personal, "My travel documents");
  });
});

describe("the wording sweep keeps every action, with a label and a tooltip in three languages", () => {
  it("has translated labels for each swapped control", () => {
    for (const k of ["addDoc", "removeNamed", "offlineSave", "offlineSaved", "working", "refresh", "remove", "close", "call", "directions"] as const) {
      const seen = new Set<string>();
      for (const lang of LANGS) { assert.ok(WALLET_COPY[lang][k].length > 1, lang + k); seen.add(WALLET_COPY[lang][k]); }
      assert.equal(seen.size, 3, k);
    }
    for (const k of ["changeNameLabel", "changeName", "report"] as const) {
      assert.equal(new Set(LANGS.map((l) => CHAT_COPY[l][k])).size, 3, k);
    }
    assert.match(WALLET_COPY.en.removeNamed, /\{name\}/);
  });
  it("labels and titles every icon control in the source", () => {
    const chat = src("components/companion/TripGroupChat.tsx");
    assert.match(chat, /data-testid="chat-change-name"[\s\S]{0,220}?aria-label=\{ct\.changeNameLabel\} title=\{ct\.changeName\}/);
    assert.match(chat, /data-testid="chat-report" aria-label=\{ct\.report\} title=\{ct\.report\}/);
    const wallet = src("components/companion/PersonalTravelWallet.tsx");
    assert.match(wallet, /data-testid="wallet-refresh" aria-label=\{wc\.refresh\} title=\{wc\.refresh\}/);
    assert.match(wallet, /data-testid="wallet-remove"[\s\S]{0,220}?aria-label=\{fill\(wc\.removeNamed/);
    const app = src("components/companion/CompanionApp.tsx");
    assert.match(app, /data-testid="wallet-row-call"[\s\S]{0,200}title=\{wc\.call\}/);
    assert.match(app, /data-testid="wallet-row-directions"[\s\S]{0,200}title=\{wc\.directions\}/);
    assert.match(app, /data-testid="wallet-offline-copy"[\s\S]{0,220}?aria-label=\{busy \? wcl\.working/);
    assert.match(src("components/companion/TravelDocumentPreview.tsx"), /data-testid="document-close"[\s\S]{0,220}?aria-label=\{wc\.close\} title=\{wc\.close\}/);
  });
  it("keeps the actions it replaced reachable (nothing removed)", () => {
    const app = src("components/companion/CompanionApp.tsx");
    assert.match(app, /href=\{\`tel:/);
    assert.match(app, /google\.com\/maps\/search/);
    assert.match(app, /changeOfflineCopy\(\)/);
    const wallet = src("components/companion/PersonalTravelWallet.tsx");
    assert.match(wallet, /setRemoveId\(document\.id\)/);
    assert.match(wallet, /picker\.current\?\.click\(\)/);
  });
});

describe("the chat opens at the latest message and stays there", () => {
  const chat = src("components/companion/TripGroupChat.tsx");
  const hook = src("components/companion/useStickToBottom.ts");
  it("counts within 80px of the end as the bottom, and anything further up as reading older messages", () => {
    assert.equal(isNearBottom({ scrollHeight: 1000, scrollTop: 600, clientHeight: 400 }), true, "exactly at the end");
    assert.equal(isNearBottom({ scrollHeight: 1000, scrollTop: 530, clientHeight: 400 }), true, "70px up is still the bottom");
    assert.equal(isNearBottom({ scrollHeight: 1000, scrollTop: 400, clientHeight: 400 }), false, "200px up is reading history");
    assert.equal(isNearBottom({ scrollHeight: 300, scrollTop: 0, clientHeight: 400 }), true, "a short chat that fits is at the bottom");
  });
  it("both chat lists use the hook: pinned on open, follow new messages, let go on scroll, re-pin on a photo or voice note loading", () => {
    assert.equal((chat.match(/useStickToBottom\(/g) ?? []).length, 2, "legacy and family chat");
    assert.equal((chat.match(/ref=\{stick\.listRef\} onScroll=\{stick\.onScroll\} onLoadCapture=\{stick\.onMediaLoad\} onLoadedMetadataCapture=\{stick\.onMediaLoad\}/g) ?? []).length, 2);
    assert.doesNotMatch(chat, /firstLoad|endOfMessages/, "the old first-load-only scrollIntoView is gone");
    assert.match(hook, /const pinned = useRef\(true\)/, "starts pinned, so the first messages land at the bottom");
    assert.match(hook, /useLayoutEffect\(\(\) => \{[\s\S]{0,200}if \(pinned\.current\) \{ snap\(\);[\s\S]{0,120}\}, \[version, total, snap\]\)/);
    assert.match(hook, /new ResizeObserver\(\(\) => \{ if \(pinned\.current\) snap\(\); \}\)/);
    assert.match(hook, /pinned\.current = near;\s*setAway\(!near\)/, "scrolling up lets go");
  });
  it("a message the reader sends always pins, and the poll never does", () => {
    assert.equal((chat.match(/stick\.pin\(\); setMessages\(data\.messages \?\? \[\]\)/g) ?? []).length, 2, "applySent in both chats");
    assert.doesNotMatch(chat, /refresh[\s\S]{0,1500}stick\.pin\(\)[\s\S]{0,40}setMessages\(data\.messages\)/);
  });
  it("opens each channel at its latest message: switching channel mounts a fresh list", () => {
    assert.match(chat, /<ChannelTripGroupChat key=\{channel \+ ":" \+ memberId\}/);
    assert.match(chat, /<LegacyChannelTripGroupChat key=\{current\.id\}/);
  });
  it("offers a jump to latest only while scrolled up, labeled in three languages", () => {
    assert.match(chat, /stick\.away && messages\.length \? <button[\s\S]{0,200}aria-label=\{stick\.unseen \? ct\.jumpLatestNew\.replace\("\{n\}", String\(stick\.unseen\)\) : ct\.jumpLatest\}/);
    assert.equal(new Set(LANGS.map((l) => CHAT_COPY[l].jumpLatest)).size, 3);
    assert.match(CHAT_COPY.he.jumpLatest, /[\u0590-\u05FF]/);
  });
  it("2.0.8: the jump button counts the messages that arrived while scrolled up, in three languages", () => {
    const hook = src("components/companion/useStickToBottom.ts");
    assert.match(chat, /useStickToBottom\(messages\.length \+ ":"[^\n]*, messages\.length\)/);
    assert.equal((chat.match(/data-testid="chat-jump-count"/g) ?? []).length, 2);
    // counts only while not pinned, resets when the reader reaches the bottom or jumps
    assert.match(hook, /if \(pinned\.current\) \{ snap\(\); setUnseen\(0\); \} else if \(added > 0\) setUnseen\(\(n\) => n \+ added\)/);
    assert.match(hook, /if \(near\) setUnseen\(0\)/);
    assert.match(hook, /pinned\.current = true; setAway\(false\); setUnseen\(0\)/);
    for (const l of LANGS) assert.match(CHAT_COPY[l].jumpLatestNew, /\{n\}/);
    assert.equal(new Set(LANGS.map((l) => CHAT_COPY[l].jumpLatestNew)).size, 3);
    assert.match(CHAT_COPY.he.jumpLatestNew, /[\u0590-\u05FF]/);
  });
});
