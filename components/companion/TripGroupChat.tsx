"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { readMessagesOffline, saveMessagesOffline } from "@/lib/offline-trip-store";
import type { TripGroupMessage } from "@/lib/trip-group-store";
import { TripChatMediaComposer, TripChatMessageBody, type TripChatSendReply } from "@/components/companion/TripChatMedia";
import { Icon } from "@/components/icons/Icon";
import { ChatPinButton, ChatPinPicker, ChatPinTag, type PinStop, type PinnedItemRef } from "@/components/companion/ChatStopPin";
import { useStickToBottom } from "@/components/companion/useStickToBottom";
import { TripChatCallRow } from "@/components/companion/TripChatCallRow";
import { CALL_ENTRIES_HEADER } from "@/lib/trip-chat-call-entries-client";
import { useTripCopy, useTripLang } from "@/components/companion/trip-lang";
import { CHAT_COPY } from "@/lib/trip-page-copy";
import { formatStamp } from "@/lib/trip-wallet-copy";
import { isDefaultChannel, MAX_CHANNEL_LABEL, MAX_CUSTOM_CHANNELS, MAX_TRAVELER_CUSTOM_CHANNELS, TRIP_CHAT_CHANNELS, type TripChatChannel, type TripChatChannelInfo } from "@/lib/trip-chat-channels";


type PinProps = {
  pinStops?: PinStop[];
  pinnedStop?: PinnedItemRef | null;
  onOpenPinnedStop?: (itemId: string) => void;
  pinReadOnly?: boolean;
};

function StopPinComposer({
  lang,
  dir,
  pinStops = [],
  pinnedStop,
  onOpenPinnedStop,
  pinReadOnly = false,
  pinnedItem,
  setPinnedItem,
  pinOpen,
  setPinOpen,
}: PinProps & {
  lang: "en" | "es" | "he";
  dir?: "rtl" | "ltr";
  pinnedItem: PinnedItemRef | null;
  setPinnedItem: (value: PinnedItemRef | null) => void;
  pinOpen: boolean;
  setPinOpen: (value: boolean | ((open: boolean) => boolean)) => void;
}) {
  const resolvedDir = dir ?? (lang === "he" ? "rtl" : "ltr");
  return (
    <div lang={lang} dir={resolvedDir} data-no-localize="" translate="no">
      {pinnedItem && (
        <ChatPinTag lang={lang} dir={resolvedDir} itemRef={pinnedItem} dow={pinStops.find((stop) => stop.itemId === pinnedItem.itemId)?.dow ?? ""} removable onRemove={() => setPinnedItem(null)} />
      )}
      {pinOpen && !pinReadOnly && (
        <ChatPinPicker lang={lang} dir={resolvedDir} stops={pinStops} onClose={() => setPinOpen(false)} onPick={(stop) => { setPinnedItem({ itemId: stop.itemId, day: stop.day, title: stop.title, time: stop.time }); setPinOpen(false); }} />
      )}
    </div>
  );
}

function MessagePinTag({ message, lang, dir, pinStops = [], onOpenPinnedStop }: { message: TripGroupMessage; lang: "en" | "es" | "he"; dir?: "rtl" | "ltr"; pinStops?: PinStop[]; onOpenPinnedStop?: (itemId: string) => void }) {
  if (!message.itemRef) return null;
  const known = pinStops.some((stop) => stop.itemId === message.itemRef?.itemId);
  return (
    <ChatPinTag
      lang={lang} dir={lang === "he" ? "rtl" : "ltr"}
      itemRef={message.itemRef}
      dow={pinStops.find((stop) => stop.itemId === message.itemRef?.itemId)?.dow ?? ""}
      missing={!known}
      onOpen={() => { if (message.itemRef && known) onOpenPinnedStop?.(message.itemRef.itemId); }}
    />
  );
}

const DEFAULT_CHANNELS: TripChatChannelInfo[] = TRIP_CHAT_CHANNELS.map(({ id, label }) => ({ id, label }));
type ChatReply = { names?: Record<string, string>; messages?: TripGroupMessage[]; member?: { id: string; name: string }; needsName?: boolean; error?: string; channels?: TripChatChannelInfo[]; layout?: "general" | "legacy"; channelGone?: boolean; unread?: Array<{ channel: string; count: number }> };
type SavedConversation = { member: NonNullable<ChatReply["member"]>; messages: TripGroupMessage[] };

function subscribeConnection(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => { window.removeEventListener("online", callback); window.removeEventListener("offline", callback); };
}
const offlineNow = () => !navigator.onLine;

function useOfflineChat() {
  return useSyncExternalStore(subscribeConnection, offlineNow, () => false);
}

function rememberConversation(key: string, data: ChatReply) {
  if (data.member && data.messages) void saveMessagesOffline(key, [{ member: data.member, messages: data.messages }]);
}


const CHANNEL_SUGGESTIONS = TRIP_CHAT_CHANNELS.filter((channel) => channel.id !== "general");
function ChannelSuggestions({ layout, channels, onPick }: { layout?: "general" | "legacy"; channels: TripChatChannelInfo[]; onPick: (label: string) => void }) {
  if (layout !== "general") return null;
  const missing = CHANNEL_SUGGESTIONS.filter((suggestion) => !channels.some((channel) => channel.label.toLowerCase() === suggestion.label.toLowerCase()));
  if (!missing.length) return null;
  return <div className="flex flex-wrap gap-2 px-4 pt-2" aria-label="Channel suggestions">
    {missing.map((suggestion) => <button key={suggestion.id} type="button" onClick={() => onPick(suggestion.label)} className="min-h-11 rounded-xl border border-dashed border-stone-400 bg-white px-3 py-2 text-sm font-medium text-[#2E211A]">{suggestion.label}</button>)}
  </div>;
}

function LegacyChannelButtons({ channels, channel, onChange, onAdd, unread = {} }: { channels: TripChatChannelInfo[]; channel: TripChatChannel; onChange: (value: TripChatChannel) => void; onAdd?: () => void; unread?: Record<string, number> }) {
  return <div role="group" aria-label="Chat channels" className="flex flex-nowrap gap-2 overflow-x-auto px-4 pt-4">
    {channels.map(item => <button key={item.id} type="button" aria-pressed={channel === item.id}
      onClick={() => onChange(item.id)}
      className={`min-h-11 shrink-0 whitespace-nowrap rounded-xl border px-3 py-2 text-sm font-medium ${channel === item.id ? "border-[#2E211A] bg-[#2E211A] text-white" : "border-stone-300 bg-white text-[#2E211A]"}`}>{item.label}{unread[item.id] ? " (" + unread[item.id] + " unread)" : ""}</button>)}
    {onAdd ? <button type="button" onClick={onAdd} className="min-h-11 rounded-xl border border-dashed border-stone-400 px-3 py-2 text-sm font-medium text-[#2E211A]">+ New channel</button> : null}
  </div>;
}
async function chatRequest(code: string, action: string, extra: Record<string, unknown> = {}): Promise<ChatReply> {
  if (code === "12345678") return { error: "The sample trip is read-only." };
  const response = await fetch("/api/trip-group", { method: "POST", headers: { "Content-Type": "application/json", ...CALL_ENTRIES_HEADER }, body: JSON.stringify({ code, action, ...extra }), cache: "no-store" });
  const data = await response.json() as ChatReply;
  if (!response.ok && !data.needsName) throw Object.assign(new Error(data.error || "Could not reach the trip chat."), { channelGone: Boolean(data.channelGone), accessLost: [401, 403, 404].includes(response.status) });
  return data;
}
function LegacyLiveTripGroupChat({ code, pinStops, pinnedStop, onOpenPinnedStop, pinReadOnly }: { code: string } & PinProps) {
  const id = useId();
  const [channels, setChannels] = useState<TripChatChannelInfo[]>(DEFAULT_CHANNELS);
  const [layout, setLayout] = useState<"general" | "legacy">();
  const [unread, setUnread] = useState<Record<string, number>>({});
  useEffect(() => {
    let stop = false;
    chatRequest(code, "unread").then((data) => {
      if (stop || !data.unread) return;
      setUnread(Object.fromEntries(data.unread.map((item) => [item.channel, item.count])));
    }).catch(() => undefined);
    return () => { stop = true; };
  }, [code]);
  const [channel, setChannel] = useState<TripChatChannel>("general");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [memberId, setMemberId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loadChannels = useCallback(async () => {
    try {
      const data = await chatRequest(code, "channels");
      if (data.channels) setChannels(data.channels);
      if (data.layout) setLayout(data.layout);
      if (data.member) setMemberId(data.member.id);
    } catch { /* the four standard channels still work */ }
  }, [code]);
  useEffect(() => { const first = window.setTimeout(() => void loadChannels(), 0); return () => clearTimeout(first); }, [loadChannels]);
  const current = channels.find(item => item.id === channel) ?? channels[0];
  async function addChannel() {
    if (busy || !label.trim()) return;
    setBusy(true); setError("");
    try {
      const data = await chatRequest(code, "add-channel", { label });
      if (data.channels) { setChannels(data.channels); const made = data.channels.find(item => item.label.toLowerCase() === label.trim().replace(/\s+/g, " ").toLowerCase()); if (made) setChannel(made.id); }
      if (data.needsName) setError("Join the conversation first, then add a channel.");
      else { setLabel(""); setAdding(false); }
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not add the channel."); }
    finally { setBusy(false); }
  }
  async function removeChannel() {
    if (busy || !current || !window.confirm(`Remove “${current.label}” and its messages for everyone on this trip?`)) return;
    setBusy(true); setError("");
    try { const data = await chatRequest(code, "remove-channel", { channel: current.id }); if (data.channels) setChannels(data.channels); setChannel("general"); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "Could not remove the channel."); }
    finally { setBusy(false); }
  }
  return <div className="flex min-h-0 flex-1 flex-col">
    <LegacyChannelButtons unread={unread} channels={channels} channel={current.id} onChange={setChannel} onAdd={() => { setAdding(value => !value); setError(""); }} />
    <ChannelSuggestions layout={layout} channels={channels} onPick={(label) => { void chatRequest(code, "add-channel", { label }).then((data) => { if (data.channels) setChannels(data.channels); }).catch(() => undefined); }} />
    {adding ? <form onSubmit={(event) => { event.preventDefault(); void addChannel(); }} className="mx-4 mt-3 flex flex-wrap items-end gap-2 rounded-2xl bg-white p-3 text-[#2E211A]">
      <div className="min-w-0 flex-1"><label htmlFor={`${id}-channel`} className="block text-sm font-semibold">New channel name</label>
        <input id={`${id}-channel`} value={label} onChange={(event) => setLabel(event.target.value)} maxLength={MAX_CHANNEL_LABEL} placeholder="e.g. Day trip to Bellagio" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3" /></div>
      <button disabled={busy || !label.trim()} className="min-h-11 rounded-xl bg-[#2E211A] px-4 text-white disabled:opacity-50">Add</button>
      <button type="button" onClick={() => setAdding(false)} className="min-h-11 px-3 underline">Cancel</button>
    </form> : null}
    {error ? <p role="alert" className="mx-4 mt-3 rounded-xl bg-white p-3 text-sm text-red-800">{error}</p> : null}
    {current.createdBy && current.createdBy === memberId ? <div className="px-4 pt-2"><button type="button" onClick={() => void removeChannel()} disabled={busy} className="min-h-11 text-sm text-stone-600 underline">Remove this channel</button></div> : null}
    <LegacyChannelTripGroupChat key={current.id} code={code} channel={current.id} label={current.label} draft={drafts[current.id] ?? ""} pinStops={pinStops} pinnedStop={pinnedStop} onOpenPinnedStop={onOpenPinnedStop} pinReadOnly={pinReadOnly}
      onJoined={(member) => { setMemberId(member.id); void loadChannels(); }}
      onGone={() => { setChannel("general"); void loadChannels(); }}
      onDraftChange={draft => setDrafts(previous => ({ ...previous, [current.id]: draft }))} />
  </div>;
}
function LegacyChannelTripGroupChat({ code, channel, label, draft, onDraftChange, onJoined, onGone, pinStops, pinnedStop, onOpenPinnedStop, pinReadOnly }: { code: string; channel: TripChatChannel; label: string; draft: string; onDraftChange: (value: string) => void; onJoined: (member: { id: string; name: string }) => void; onGone: () => void } & PinProps) {
  const id = useId();
  const lang = useTripLang();
  const ct = CHAT_COPY[lang];
  const [messages, setMessages] = useState<TripGroupMessage[]>([]);
  const [member, setMember] = useState<ChatReply["member"]>();
  const [pinnedItem, setPinnedItem] = useState<PinnedItemRef | null>(pinnedStop ?? null);
  const [pinOpen, setPinOpen] = useState(false);
  useEffect(() => { if (pinnedStop) setPinnedItem(pinnedStop); }, [pinnedStop]);
  const [needsName, setNeedsName] = useState(false);
  // Current names from the trip roster: a rename shows on old messages too.
  const [names, setNames] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const cursor = useRef<string | undefined>(undefined);
  // Opens on the newest message, follows new ones while the reader is at the bottom, and lets go when they scroll up.
  const stick = useStickToBottom(messages.length + ":" + (messages.at(-1)?.id ?? "") + ":" + (member?.id ?? ""), messages.length);
  const joined = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const offline = useOfflineChat();
  const cacheKey = `group:${code}:${channel}`;
  const sequence = useRef(0);
  const mutating = useRef(false);
  const request = useCallback((action: string, extra: Record<string, unknown> = {}) => chatRequest(code, action, { channel, ...extra }), [code, channel]);
  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    try {
      if (!navigator.onLine) {
        const saved = (await readMessagesOffline<SavedConversation>(cacheKey))?.[0];
        if (current !== sequence.current) return;
        if (saved) { setMember(saved.member); setMessages(saved.messages); cursor.current = saved.messages.at(-1)?.id; }
        setError("");
        return;
      }
      const data = await request("read", cursor.current ? { after: cursor.current } : {});
      if (current !== sequence.current) return;
      setNeedsName(Boolean(data.needsName));
      if (data.needsName) { setMember(undefined); setMessages([]); cursor.current = undefined; void saveMessagesOffline(cacheKey, []); }
      joined.current = Boolean(data.member);
      if (data.member) setMember(data.member);
      if (data.names) setNames(data.names);
      if (data.messages) { setMessages(data.messages); cursor.current = data.messages.at(-1)?.id; }
      rememberConversation(cacheKey, data);
      setError("");
    } catch (problem) { if (current === sequence.current) {
      if (problem && typeof problem === "object" && "accessLost" in problem && problem.accessLost) { setMember(undefined); setMessages([]); cursor.current = undefined; joined.current = false; void saveMessagesOffline(cacheKey, []); }
      setError(problem instanceof Error ? problem.message : "Could not load messages.");
    } }
    finally { if (current === sequence.current) setLoading(false); }
  }, [request, cacheKey]);
  const invalidate = useCallback(() => { ++sequence.current; }, []);
  // Every 10 seconds while a conversation is moving, easing off to once a
  // minute when it goes quiet — most of an open chat's life is quiet, and each
  // check is a request on the free plans this runs on. Any new message, a send
  // or coming back to the tab puts it straight back to 10 seconds.
  const quietSince = useRef(Date.now());
  const lastSeen = useRef<string | undefined>(undefined);
  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const delay = () => { const quiet = Date.now() - quietSince.current; return quiet < 60_000 ? 10_000 : quiet < 300_000 ? 30_000 : 60_000; };
    const poll = async () => {
      if (stopped) return;
      if (joined.current && !mutating.current && document.visibilityState === "visible" && navigator.onLine) {
        await refresh();
        if (cursor.current !== lastSeen.current) { lastSeen.current = cursor.current; quietSince.current = Date.now(); }
      }
      if (!stopped) timer = window.setTimeout(() => void poll(), delay());
    };
    const wake = () => { quietSince.current = Date.now(); window.clearTimeout(timer); timer = window.setTimeout(async () => { await refresh(); if (!stopped) timer = window.setTimeout(() => void poll(), delay()); }, 0); };
    timer = window.setTimeout(async () => { await refresh(); lastSeen.current = cursor.current; if (!stopped) timer = window.setTimeout(() => void poll(), delay()); }, 0);
    const onVisible = () => { if (document.visibilityState === "visible") wake(); };
    window.addEventListener("online", wake); document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; invalidate(); window.clearTimeout(timer); window.removeEventListener("online", wake); document.removeEventListener("visibilitychange", onVisible); };
  }, [refresh, invalidate]);
  async function join() {
    setBusy(true); setError(""); mutating.current = true;
    try { const data = await request("join", { name }); setMember(data.member); if (data.member) onJoined(data.member); setNeedsName(false); await refresh(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "Could not join the chat."); }
    finally { mutating.current = false; setBusy(false); }
  }
  async function send() {
    if (busy || offline || !draft.trim()) return;
    const text = draft.trim(); setBusy(true); setError(""); mutating.current = true; ++sequence.current;
    try { const data = await request("send", { text, ...(pinnedItem ? { itemRef: pinnedItem } : {}) }); setPinnedItem(null); setPinOpen(false); if (data.needsName) { setNeedsName(true); return; } applySent(data); onDraftChange(""); }
    catch (problem) { if ((problem as { channelGone?: boolean }).channelGone) { onGone(); return; } setError(problem instanceof Error ? problem.message : "Your message was not sent. Try again."); }
    finally { mutating.current = false; setBusy(false); }
  }
  // A text, photo or voice-note send all answer with the conversation.
  function applySent(data: ChatReply | TripChatSendReply) {
    if (data.needsName) { setNeedsName(true); return; }
    ++sequence.current;
    if (data.names) setNames(data.names); stick.pin(); setMessages(data.messages ?? []); rememberConversation(cacheKey, { ...data, member: data.member ?? member }); cursor.current = data.messages?.at(-1)?.id; quietSince.current = Date.now();
  }
  return <section className="flex min-h-0 flex-1 flex-col gap-3 p-4 text-[#2E211A]" aria-labelledby={`${id}-heading`}>
    <div><h2 id={`${id}-heading`} className="text-lg font-semibold">{label}</h2><p className="mt-1 text-sm leading-6 text-stone-600">{ct.introCode}</p></div>
    {offline && <p role="status" className="rounded-xl bg-stone-100 p-3 text-sm">{member ? ct.offlineMember : ct.offlineNone}</p>}
    {loading ? <p role="status">{ct.opening}</p> : null}
    {error ? <p role="alert" className="rounded-xl bg-white p-3 text-sm text-red-800">{error} <button type="button" onClick={() => void refresh()} className="min-h-11 px-2 font-semibold underline">{ct.tryAgain}</button></p> : null}
    {needsName ? <form onSubmit={(event) => { event.preventDefault(); void join(); }} className="rounded-2xl bg-white p-4">
      <label htmlFor={`${id}-name`} className="block text-sm font-semibold">{ct.yourName}</label><input id={`${id}-name`} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} autoComplete="given-name" required className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3" />
      <button disabled={busy || offline || !name.trim()} className="mt-3 min-h-11 rounded-xl bg-[#2E211A] px-5 text-white disabled:opacity-50">{ct.join}</button>
    </form> : member ? <>
      <div className="text-sm text-stone-600">{ct.chattingAs} {member.name} <button type="button" data-testid="chat-change-name" onClick={() => { setName(member.name); setNeedsName(true); }} aria-label={ct.changeNameLabel} title={ct.changeName} className="inline-grid size-11 place-items-center rounded-full align-middle text-[#2E211A] hover:bg-stone-100"><Icon name="pencil" className="size-[18px]" strokeWidth={2} /></button></div>
      <div className="relative flex min-h-0 flex-1 flex-col"><ol ref={stick.listRef} onScroll={stick.onScroll} onLoadCapture={stick.onMediaLoad} onLoadedMetadataCapture={stick.onMediaLoad} aria-label={ct.messages} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain py-2">{messages.map((message) => message.kind === "call" ? <TripChatCallRow key={message.id} message={message} /> : <li key={message.id} id={`message-${message.id}`} dir="auto" className={`max-w-[92%] rounded-2xl px-4 py-3 [unicode-bidi:plaintext] ${message.memberId === member.id ? "self-end bg-[#2E211A] text-white" : "self-start bg-white"}`}>
        <p className="text-xs font-semibold">{message.memberId === member.id ? ct.you : names[message.memberId] ?? message.name}</p><TripChatMessageBody message={message} code={code} mine={message.memberId === member.id} /><MessagePinTag message={message} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} pinStops={pinStops} onOpenPinnedStop={onOpenPinnedStop} />{message.pinned ? <p className="mt-1 text-xs font-semibold">Pinned</p> : null}{message.linkedItem ? <p className="mt-1 text-xs">Linked to {message.linkedItem.title}</p> : null}<span className="mt-1 inline-flex items-center gap-3"><button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label={message.pinned ? "Unpin" : "Pin"} title={message.pinned ? "Unpin" : "Pin"} onClick={() => { void chatRequest(code, message.pinned ? "unpin" : "pin", { messageId: message.id, channel }).then(() => setMessages((current) => current.map((item) => item.id === message.id ? { ...item, pinned: !message.pinned } : item))); }}><Icon name={message.pinned ? "pin-filled" : "pin"} /></button><button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label="Link to item" title="Link to item" onClick={() => { const title = window.prompt("Link to itinerary item"); if (!title) return; void chatRequest(code, "link-item", { messageId: message.id, channel, itemKind: "activity", itemId: title }).then(() => setMessages((current) => current.map((item) => item.id === message.id ? { ...item, linkedItem: { kind: "activity", id: title, title } } : item))); }}><Icon name="paperclip" /></button></span><time dateTime={message.at} className="mt-1 block text-xs opacity-80"><bdi>{formatStamp(message.at, lang)}</bdi></time>
      </li>)}</ol>{stick.away && messages.length ? <button type="button" data-testid="chat-jump-latest" onClick={stick.jumpToLatest} aria-label={stick.unseen ? ct.jumpLatestNew.replace("{n}", String(stick.unseen)) : ct.jumpLatest} title={stick.unseen ? ct.jumpLatestNew.replace("{n}", String(stick.unseen)) : ct.jumpLatest} className="relative z-10 mb-1 ms-auto grid size-11 shrink-0 place-items-center self-end rounded-full border border-slate-200 bg-white text-[#2E211A] shadow-md"><Icon name="chevron-down" className="size-5" strokeWidth={2} />{stick.unseen ? <span data-testid="chat-jump-count" aria-hidden="true" className="absolute -top-2 -end-1 grid min-w-5 place-items-center rounded-full bg-[#2E211A] px-1.5 text-[11px] font-bold leading-5 text-white">{stick.unseen > 99 ? "99+" : stick.unseen}</span> : null}</button> : null}</div>
      {!messages.length && !loading ? <p className="text-sm text-stone-600">{ct.noMessages}</p> : null}
      <div className="mt-auto shrink-0">
        <StopPinComposer lang={lang} dir={lang === "he" ? "rtl" : "ltr"} pinStops={pinStops} pinnedItem={pinnedItem} setPinnedItem={setPinnedItem} pinOpen={pinOpen} setPinOpen={setPinOpen} pinReadOnly={pinReadOnly} />
        <TripChatMediaComposer code={code} channel={channel} disabled={busy || offline} onSent={applySent} draft={draft} onDraftChange={onDraftChange} onSendText={() => void send()} textBusy={busy} leading={<ChatPinButton lang={lang} dir={lang === "he" ? "rtl" : "ltr"} disabled={pinReadOnly || busy} onClick={() => setPinOpen((open) => !open)} />} />
      </div>
    </> : null}
  </section>;
}

function ChannelButtons({ channels, channel, onChange, onAdd, unread = {} }: { channels: TripChatChannelInfo[]; channel: TripChatChannel; onChange: (value: TripChatChannel) => void; onAdd?: () => void; unread?: Record<string, number> }) {
  const t = useTripCopy();
  const lang = useTripLang();
  const ct = CHAT_COPY[lang];
  return <div role="group" aria-label="Chat channels" className="flex shrink-0 gap-2 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 [scrollbar-width:none]">
    {channels.map(item => <button key={item.id} type="button" aria-pressed={channel === item.id}
      onClick={() => onChange(item.id)}
      className={`min-h-11 shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold ${channel === item.id ? "border-[#2E211A] bg-[#2E211A] text-white" : "border-stone-300 bg-white text-[#2E211A]"}`}>{t.channels[item.id] ?? item.label}{unread[item.id] ? " (" + unread[item.id] + " unread)" : ""}</button>)}
    {onAdd ? <button type="button" data-testid="chat-add-channel" onClick={onAdd} aria-label={ct.addChannel} title={ct.addChannel} className="min-h-11 shrink-0 rounded-full border border-dashed border-stone-400 bg-white px-3.5 py-2 text-sm font-semibold text-[#2E211A]">+</button> : null}
  </div>;
}
function LiveTripGroupChat({ code, family, memberId, initialChannel = "general", pinStops, pinnedStop, onOpenPinnedStop, pinReadOnly }: { code: string; family?: boolean; memberId?: string; initialChannel?: "general" | "plans" } & PinProps) {
  const id = useId();
  const lang = useTripLang();
  const ct = CHAT_COPY[lang];
  const [channels, setChannels] = useState<TripChatChannelInfo[]>(DEFAULT_CHANNELS);
  const [layout, setLayout] = useState<"general" | "legacy">();
  const [unread, setUnread] = useState<Record<string, number>>({});
  useEffect(() => {
    let stop = false;
    chatRequest(code, "unread").then((data) => {
      if (stop || !data.unread) return;
      setUnread(Object.fromEntries(data.unread.map((item) => [item.channel, item.count])));
    }).catch(() => undefined);
    return () => { stop = true; };
  }, [code]);
  const [channel, setChannel] = useState<TripChatChannel>(initialChannel);
  const [drafts, setDrafts] = useState<Partial<Record<TripChatChannel, string>>>({});
  const [selfId, setSelfId] = useState<string | undefined>(memberId);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameLabel, setRenameLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadChannels = useCallback(async () => {
    try {
      const data = await chatRequest(code, "channels");
      if (data.channels) setChannels(data.channels);
      if (data.layout) setLayout(data.layout);
      if (data.member?.id) setSelfId(data.member.id);
    } catch { /* the four standard channels still work */ }
  }, [code]);
  useEffect(() => { const first = window.setTimeout(() => void loadChannels(), 0); return () => clearTimeout(first); }, [loadChannels]);

  const current = channels.find(item => item.id === channel) ?? channels[0];
  const customCount = channels.filter(c => !isDefaultChannel(c.id)).length;
  const myCustomCount = channels.filter(c => !isDefaultChannel(c.id) && c.createdBy && c.createdBy === (selfId ?? memberId)).length;
  const canAdd = customCount < MAX_CUSTOM_CHANNELS && myCustomCount < MAX_TRAVELER_CUSTOM_CHANNELS;
  const isOwnerOfCurrent = !isDefaultChannel(current.id) && Boolean(current.createdBy) && current.createdBy === (selfId ?? memberId);

  async function addChannel() {
    if (busy || !newLabel.trim()) return;
    setBusy(true); setError("");
    try {
      const data = await chatRequest(code, "add-channel", { label: newLabel });
      if (data.channels) {
        setChannels(data.channels);
        const norm = newLabel.trim().replace(/\s+/g, " ").toLowerCase();
        const made = data.channels.find(item => item.label.toLowerCase() === norm);
        if (made) setChannel(made.id);
      }
      setNewLabel(""); setAdding(false);
    } catch (problem) { setError(problem instanceof Error ? problem.message : ct.e500); }
    finally { setBusy(false); }
  }

  async function renameChannel() {
    if (busy || !renameLabel.trim() || !current) return;
    setBusy(true); setError("");
    try {
      const data = await chatRequest(code, "rename-channel", { channelId: current.id, label: renameLabel });
      if (data.channels) setChannels(data.channels);
      setRenaming(false); setRenameLabel("");
    } catch (problem) { setError(problem instanceof Error ? problem.message : ct.e500); }
    finally { setBusy(false); }
  }

  async function removeChannel() {
    if (busy || !current || !window.confirm(ct.removeChannelConfirm.replace("{label}", current.label))) return;
    setBusy(true); setError("");
    try {
      const data = await chatRequest(code, "remove-channel", { channel: current.id });
      if (data.channels) setChannels(data.channels);
      setChannel("general"); setRenaming(false);
    } catch (problem) { setError(problem instanceof Error ? problem.message : ct.e500); }
    finally { setBusy(false); }
  }

  return <div className="flex min-h-0 flex-1 flex-col">
    <ChannelButtons unread={unread} channels={channels} channel={current.id} onChange={(next) => { setChannel(next); setRenaming(false); setError(""); }} onAdd={canAdd ? () => { setAdding(v => !v); setRenaming(false); setError(""); } : undefined} />
    <ChannelSuggestions layout={layout} channels={channels} onPick={(label) => { void chatRequest(code, "add-channel", { label }).then((data) => { if (data.channels) setChannels(data.channels); }).catch(() => undefined); }} />
    {adding ? <form onSubmit={(event) => { event.preventDefault(); void addChannel(); }} className="mx-3 mt-2 flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-[#2E211A]">
      <div className="min-w-0 flex-1"><label htmlFor={`${id}-add-ch`} className="block text-sm font-semibold">{ct.newChannelName}</label>
        <input id={`${id}-add-ch`} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} maxLength={MAX_CHANNEL_LABEL} placeholder={ct.channelPh} dir="auto" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm" /></div>
      <button disabled={busy || !newLabel.trim()} className="min-h-11 rounded-xl bg-[#2E211A] px-4 text-sm font-semibold text-white disabled:opacity-50">{ct.add}</button>
      <button type="button" onClick={() => setAdding(false)} className="min-h-11 px-3 text-sm underline">{ct.cancel}</button>
    </form> : null}
    {isOwnerOfCurrent ? <div className="flex flex-wrap items-center gap-3 px-3 pt-2">
      {renaming ? <form onSubmit={(event) => { event.preventDefault(); void renameChannel(); }} className="flex w-full flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 text-[#2E211A]">
        <input value={renameLabel} onChange={(e) => setRenameLabel(e.target.value)} maxLength={MAX_CHANNEL_LABEL} aria-label={ct.renameChannel} dir="auto" className="min-h-10 min-w-0 flex-1 rounded-xl border border-stone-300 px-3 text-sm" />
        <button disabled={busy || !renameLabel.trim()} className="min-h-10 rounded-xl bg-[#2E211A] px-3 text-xs font-semibold text-white disabled:opacity-50">{ct.save}</button>
        <button type="button" onClick={() => { setRenaming(false); setRenameLabel(""); }} className="min-h-10 px-2 text-xs underline">{ct.cancel}</button>
      </form> : <>
        <button type="button" data-testid="chat-rename-channel" onClick={() => { setRenaming(true); setRenameLabel(current.label); setError(""); }} disabled={busy} className="min-h-10 text-xs font-semibold text-[#2E211A] underline">{ct.renameChannel}</button>
        <button type="button" data-testid="chat-remove-channel" onClick={() => void removeChannel()} disabled={busy} className="min-h-10 text-xs text-stone-600 underline">{ct.removeChannel}</button>
      </>}
    </div> : null}
    {error ? <p role="alert" className="mx-3 mt-2 rounded-xl bg-white p-3 text-sm text-red-800">{error}</p> : null}
    <ChannelTripGroupChat key={channel + ":" + memberId} code={code} family={family} memberId={memberId} channel={current.id} channelLabel={current.label} draft={drafts[current.id] ?? ""} pinStops={pinStops} pinnedStop={pinnedStop} onOpenPinnedStop={onOpenPinnedStop} pinReadOnly={pinReadOnly}
      onDraftChange={draft => setDrafts(previous => ({ ...previous, [current.id]: draft }))} />
  </div>;
}
function ChannelTripGroupChat({ code, family, memberId, channel, channelLabel, draft, onDraftChange, pinStops, pinnedStop, onOpenPinnedStop, pinReadOnly }: { code: string; family?: boolean; memberId?: string; channel: TripChatChannel; channelLabel?: string; draft: string; onDraftChange: (value: string) => void } & PinProps) {
  const id = useId();
  const lang = useTripLang();
  const ct = CHAT_COPY[lang];
  const [messages, setMessages] = useState<TripGroupMessage[]>([]);
  const [member, setMember] = useState<ChatReply["member"]>();
  const [pinnedItem, setPinnedItem] = useState<PinnedItemRef | null>(pinnedStop ?? null);
  const [pinOpen, setPinOpen] = useState(false);
  useEffect(() => { if (pinnedStop) setPinnedItem(pinnedStop); }, [pinnedStop]);
  const [needsName, setNeedsName] = useState(false);
  useEffect(() => {
    let detail: { id?: string } | null = null;
    try { detail = JSON.parse(sessionStorage.getItem("wg-open-message") || "null"); } catch { detail = null; }
    if (!detail?.id || !messages.length) return;
    const target = document.getElementById("message-" + detail.id);
    if (!target) return;
    sessionStorage.removeItem("wg-open-message");
    target.scrollIntoView({ block: "center" });
  }, [messages]);
  // Current names from the trip roster: a rename shows on old messages too.
  const [names, setNames] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const label = channelLabel ?? TRIP_CHAT_CHANNELS.find(item => item.id === channel)?.label ?? channel;
  const cursor = useRef<string | undefined>(undefined);
  // Opens on the newest message, follows new ones while the reader is at the bottom, and lets go when they scroll up.
  const stick = useStickToBottom(messages.length + ":" + (messages.at(-1)?.id ?? "") + ":" + (member?.id ?? ""), messages.length);
  const joined = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const offline = useOfflineChat();
  const cacheKey = `family:${memberId ?? "unavailable"}:${code}:${channel}`;
  const [reported, setReported] = useState("");
  const sequence = useRef(0);
  const mutating = useRef(false);
  const request = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (code === "12345678") return { error: "The sample trip is read-only." };
    const response = await fetch("/api/trip-group", { method: "POST", headers: { "Content-Type": "application/json", ...CALL_ENTRIES_HEADER }, body: JSON.stringify({ code, action, channel, ...extra }), cache: "no-store" });
    const data = await response.json() as ChatReply;
    if (!response.ok && !data.needsName) throw Object.assign(new Error(data.error || "Could not reach the trip chat."), { accessLost: [401, 403, 404].includes(response.status) });
    return data;
  }, [code]);
  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    try {
      if (!navigator.onLine) {
        const saved = (await readMessagesOffline<SavedConversation>(cacheKey))?.[0];
        if (current !== sequence.current) return;
        if (saved && memberId && saved.member?.id === memberId) { setMember(saved.member); setMessages(saved.messages); cursor.current = saved.messages.at(-1)?.id; }
        setError("");
        return;
      }
      const data = await request("read", cursor.current ? { after: cursor.current } : {});
      if (family && (!memberId || data.member?.id !== memberId)) throw Object.assign(new Error("Your account changed. Reopen your trip to continue."), {accessLost:true});
      if (current !== sequence.current) return;
      setNeedsName(Boolean(data.needsName));
      if (data.needsName) { setMember(undefined); setMessages([]); cursor.current = undefined; void saveMessagesOffline(cacheKey, []); }
      joined.current = Boolean(data.member);
      if (data.member) setMember(data.member);
      if (data.names) setNames(data.names);
      if (data.messages) { setMessages(data.messages); cursor.current = data.messages.at(-1)?.id; }
      rememberConversation(cacheKey, data);
      setError("");
    } catch (problem) { if (current === sequence.current) {
      if (problem && typeof problem === "object" && "accessLost" in problem && problem.accessLost) { setMember(undefined); setMessages([]); cursor.current = undefined; joined.current = false; void saveMessagesOffline(cacheKey, []); }
      setError(problem instanceof Error ? problem.message : "Could not load messages.");
    } }
    finally { if (current === sequence.current) setLoading(false); }
  }, [request, cacheKey, memberId, family]);
  const invalidate = useCallback(() => { ++sequence.current; }, []);
  const quietSince = useRef(Date.now());
  const lastSeen = useRef<string | undefined>(undefined);
  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const delay = () => { const quiet = Date.now() - quietSince.current; return quiet < 60_000 ? 10_000 : quiet < 300_000 ? 30_000 : 60_000; };
    const poll = async () => {
      if (stopped) return;
      if (joined.current && !mutating.current && document.visibilityState === "visible" && navigator.onLine) {
        await refresh();
        if (cursor.current !== lastSeen.current) { lastSeen.current = cursor.current; quietSince.current = Date.now(); }
      }
      if (!stopped) timer = window.setTimeout(() => void poll(), delay());
    };
    const wake = () => {
      quietSince.current = Date.now();
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => { await refresh(); if (!stopped) timer = window.setTimeout(() => void poll(), delay()); }, 0);
    };
    wake();
    const onVisible = () => { if (document.visibilityState === "visible") wake(); };
    window.addEventListener("online", wake); document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; invalidate(); clearTimeout(timer); window.removeEventListener("online", wake); document.removeEventListener("visibilitychange", onVisible); };
  }, [refresh, invalidate]);
  async function join() {
    setBusy(true); setError(""); mutating.current = true;
    try { const data = await request("join", { name }); setMember(data.member); setNeedsName(false); await refresh(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "Could not join the chat."); }
    finally { mutating.current = false; setBusy(false); }
  }
  async function send() {
    if (busy || offline || !draft.trim()) return;
    const text = draft.trim(); setBusy(true); setError(""); mutating.current = true; ++sequence.current;
    try { const data = await request("send", { text, ...(pinnedItem ? { itemRef: pinnedItem } : {}) }); setPinnedItem(null); setPinOpen(false); if (data.needsName) { setNeedsName(true); return; } applySent(data); onDraftChange(""); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "Your message was not sent. Try again."); }
    finally { mutating.current = false; setBusy(false); }
  }
  // A text, photo or voice-note send all answer with the conversation.
  function applySent(data: ChatReply | TripChatSendReply) {
    if (data.needsName) { setNeedsName(true); return; }
    ++sequence.current;
    if (data.names) setNames(data.names); stick.pin(); setMessages(data.messages ?? []); rememberConversation(cacheKey, { ...data, member: data.member ?? member }); cursor.current = data.messages?.at(-1)?.id; quietSince.current = Date.now();
  }
  async function report(messageId: string, reportKind: "message" | "traveler") {
    setError("");
    setReported("");
    try {
      await request("report", { messageId, reportKind });
      setReported(ct.reportSent);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The report could not be sent. Try again.");
    }
  }
  return <section className="flex min-h-0 flex-1 flex-col gap-2 p-3 text-[#2E211A]" aria-labelledby={`${id}-heading`}>
    <div className="shrink-0"><h2 id={`${id}-heading`} className="sr-only">{label}</h2><p title={family ? ct.introFamilyFull : undefined} data-testid="chat-intro" className="text-xs leading-5 text-slate-600">{family ? ct.introFamily : ct.introCode}</p></div>
    {reported && <p role="status" className="text-sm">{reported}</p>}
    {offline && <p role="status" className="rounded-xl bg-stone-100 p-3 text-sm">{member ? ct.offlineMember : ct.offlineNone}</p>}
    {loading ? <p role="status">{ct.opening}</p> : null}
    {error ? <p role="alert" className="rounded-xl bg-white p-3 text-sm text-red-800">{error} <button type="button" onClick={() => void refresh()} className="min-h-11 px-2 font-semibold underline">{ct.tryAgain}</button></p> : null}
    {needsName && family ? <p role="alert" className="rounded-xl bg-white p-4 text-sm">{ct.signInInvite}</p> : needsName ? <form onSubmit={(event) => { event.preventDefault(); void join(); }} className="rounded-2xl bg-white p-4">
      <label htmlFor={`${id}-name`} className="block text-sm font-semibold">{ct.yourName}</label><input id={`${id}-name`} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} autoComplete="given-name" required className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 px-3" />
      <button disabled={busy || offline || !name.trim()} className="mt-3 min-h-11 rounded-xl bg-[#2E211A] px-5 text-white disabled:opacity-50">{ct.join}</button>
    </form> : member ? <>
      <div className="text-sm text-stone-600">{ct.chattingAs} {member.name} {!family && <button type="button" data-testid="chat-change-name" onClick={() => { setName(member.name); setNeedsName(true); }} aria-label={ct.changeNameLabel} title={ct.changeName} className="inline-grid size-11 place-items-center rounded-full align-middle text-[#2E211A] hover:bg-stone-100"><Icon name="pencil" className="size-[18px]" strokeWidth={2} /></button>}</div>
      <div className="relative flex min-h-0 flex-1 flex-col"><ol ref={stick.listRef} onScroll={stick.onScroll} onLoadCapture={stick.onMediaLoad} onLoadedMetadataCapture={stick.onMediaLoad} aria-label={ct.messages} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain py-2">{messages.map((message) => message.kind === "call" ? <TripChatCallRow key={message.id} message={message} /> : <li key={message.id} id={`message-${message.id}`} dir="auto" className={`max-w-[92%] rounded-2xl px-4 py-3 [unicode-bidi:plaintext] ${message.memberId === member.id ? "self-end bg-[#2E211A] text-white" : "self-start bg-white"}`}>
        <p className="text-xs font-semibold">{message.memberId === member.id ? ct.you : names[message.memberId] ?? message.name}</p><TripChatMessageBody message={message} code={code} mine={message.memberId === member.id} /><MessagePinTag message={message} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} pinStops={pinStops} onOpenPinnedStop={onOpenPinnedStop} />{message.pinned ? <p className="mt-1 text-xs font-semibold">Pinned</p> : null}{message.linkedItem ? <p className="mt-1 text-xs">Linked to {message.linkedItem.title}</p> : null}<span className="mt-1 inline-flex items-center gap-3"><button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label={message.pinned ? "Unpin" : "Pin"} title={message.pinned ? "Unpin" : "Pin"} onClick={() => { void chatRequest(code, message.pinned ? "unpin" : "pin", { messageId: message.id, channel }).then(() => setMessages((current) => current.map((item) => item.id === message.id ? { ...item, pinned: !message.pinned } : item))); }}><Icon name={message.pinned ? "pin-filled" : "pin"} /></button><button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label="Link to item" title="Link to item" onClick={() => { const title = window.prompt("Link to itinerary item"); if (!title) return; void chatRequest(code, "link-item", { messageId: message.id, channel, itemKind: "activity", itemId: title }).then(() => setMessages((current) => current.map((item) => item.id === message.id ? { ...item, linkedItem: { kind: "activity", id: title, title } } : item))); }}><Icon name="paperclip" /></button></span><time dateTime={message.at} className="mt-1 block text-xs opacity-80"><bdi>{formatStamp(message.at, lang)}</bdi></time>
        {family && message.memberId !== member.id && <details className="mt-1">
          <summary data-testid="chat-report" aria-label={ct.report} title={ct.report} className="flex size-11 cursor-pointer list-none items-center justify-center rounded-full hover:bg-stone-100 [&::-webkit-details-marker]:hidden"><Icon name="flag" className="size-[18px]" strokeWidth={2} /></summary>
          <div className="flex flex-wrap gap-x-3">
            <button type="button" className="min-h-11 text-xs underline" onClick={() => void report(message.id, "message")}>{ct.reportMessage}</button>
            <button type="button" className="min-h-11 text-xs underline" onClick={() => void report(message.id, "traveler")}>{ct.reportTraveler}</button>
          </div>
        </details>}
      </li>)}</ol>{stick.away && messages.length ? <button type="button" data-testid="chat-jump-latest" onClick={stick.jumpToLatest} aria-label={stick.unseen ? ct.jumpLatestNew.replace("{n}", String(stick.unseen)) : ct.jumpLatest} title={stick.unseen ? ct.jumpLatestNew.replace("{n}", String(stick.unseen)) : ct.jumpLatest} className="relative z-10 mb-1 ms-auto grid size-11 shrink-0 place-items-center self-end rounded-full border border-slate-200 bg-white text-[#2E211A] shadow-md"><Icon name="chevron-down" className="size-5" strokeWidth={2} />{stick.unseen ? <span data-testid="chat-jump-count" aria-hidden="true" className="absolute -top-2 -end-1 grid min-w-5 place-items-center rounded-full bg-[#2E211A] px-1.5 text-[11px] font-bold leading-5 text-white">{stick.unseen > 99 ? "99+" : stick.unseen}</span> : null}</button> : null}</div>
      {!messages.length && !loading ? <p className="text-sm text-stone-600">{ct.noMessages}</p> : null}
      <div className="mt-auto shrink-0">
        <StopPinComposer lang={lang} dir={lang === "he" ? "rtl" : "ltr"} pinStops={pinStops} pinnedItem={pinnedItem} setPinnedItem={setPinnedItem} pinOpen={pinOpen} setPinOpen={setPinOpen} pinReadOnly={pinReadOnly} />
        <TripChatMediaComposer code={code} channel={channel} disabled={busy || offline} onSent={applySent} draft={draft} onDraftChange={onDraftChange} onSendText={() => void send()} textBusy={busy} leading={<ChatPinButton lang={lang} dir={lang === "he" ? "rtl" : "ltr"} disabled={pinReadOnly || busy} onClick={() => setPinOpen((open) => !open)} />} />
      </div>
    </> : null}
  </section>;
}

function SampleTripGroupChat({ initialChannel = "general" }: { initialChannel?: "general" | "plans" }) {
  const [channel, setChannel] = useState<TripChatChannel>(initialChannel);
  useEffect(() => {
    let detail: { channel?: string; id?: string } | null = null;
    try { detail = JSON.parse(sessionStorage.getItem("wg-open-message") || "null"); sessionStorage.removeItem("wg-open-message"); } catch { detail = null; }
    if (!detail) return;
    if (detail.channel === "general" || detail.channel === "plans" || detail.channel === "hotels" || detail.channel === "flights") setChannel(detail.channel as TripChatChannel);
    const id = detail.id;
    if (id) window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "center" }), 50);
  }, []);
  const lang = useTripLang();
  const t = useTripCopy();
  const samples = t.samples;
  return <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-[#2E211A]" aria-label="Sample trip group chat">
    <p dir="auto" className="text-xs leading-5 text-slate-600">{t.example}</p>
    <ChannelButtons channels={TRIP_CHAT_CHANNELS.map(c => ({ id: c.id, label: c.label }))} channel={channel} onChange={setChannel} />
    <h3 className="text-sm font-semibold">{t.channels[channel] ?? TRIP_CHAT_CHANNELS.find(item => item.id === channel)!.label}</h3>
    <div id={`sample-${channel}-0`} className="rounded-2xl bg-white p-4"><p dir="auto" className="text-xs font-semibold">Miriam · {t.sampleTag}</p><p dir="auto" className="mt-1 text-sm leading-6">{samples[channel][0]}</p></div>
    <div id={`sample-${channel}-1`} className="ms-6 rounded-2xl bg-[#2E211A] p-4 text-white"><p dir="auto" className="text-xs font-semibold">David · {t.sampleTag}</p><p dir="auto" className="mt-1 text-sm leading-6">{samples[channel][1]}</p></div>
    <div className="mt-auto flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-2">
      <span className="min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 text-base text-slate-400">{CHAT_COPY[lang].placeholder}</span>
      <div className="flex items-center gap-1">
        <ChatPinButton lang={lang} dir={lang === "he" ? "rtl" : "ltr"} disabled onClick={() => {}} />
        <span aria-hidden="true" className="grid size-11 place-items-center text-[#2E211A]"><Icon name="paperclip" className="size-[22px]" /></span>
        <span aria-hidden="true" className="grid size-11 place-items-center text-[#2E211A]"><Icon name="camera" className="size-[22px]" /></span>
      </div>
    </div>
  </section>;
}
export default function TripGroupChat({ code, preview = false, family, memberId, initialChannel, pinStops, pinnedStop, onOpenPinnedStop, pinReadOnly }: { code?: string; preview?: boolean; family?: boolean; memberId?: string; initialChannel?: "general" | "plans" } & PinProps) {
  if (preview) return <SampleTripGroupChat initialChannel={initialChannel} />;
  if (!code) return null;
  return family ? <LiveTripGroupChat key={code} code={code} family memberId={memberId} initialChannel={initialChannel} pinStops={pinStops} pinnedStop={pinnedStop} onOpenPinnedStop={onOpenPinnedStop} pinReadOnly={pinReadOnly} /> : <LegacyLiveTripGroupChat key={code} code={code} pinStops={pinStops} pinnedStop={pinnedStop} onOpenPinnedStop={onOpenPinnedStop} pinReadOnly={pinReadOnly} />;
}
