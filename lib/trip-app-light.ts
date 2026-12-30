/**
 * Trip app pages (/t/<code>/app and /i/<code>/app) without Next on the request.
 *
 * The document is a build-time shell. The browser then loads the same props
 * the Next page would have rendered, from /api/trip-app/bootstrap.
 * Access follows app/t/[shareId]/app/page.tsx and app/i/[shareId]/app/page.tsx.
 * Imports stay on account-core and the slim traveler identity, not account-store.
 */

import {
  accountCookieName,
  getAccountData,
  getAccountRecord,
  normalizeId,
  readJson,
  readSessionEmail,
  shareKey,
  travelerShareKey,
  withTrips,
} from "./account-core";
import { brandFromRequestHeaders } from "./site-brand-core";
import { grantOf, travelerCodesEnabled, webTravelerForDoor, webTravelers } from "./traveler-identity";
import { emptyItinerary, redactForTraveler, travelerUnitKey, type Itinerary } from "@/data/itinerary";
import { sharedTripPictures, travelerAttachments, tripPictureUrls, withoutAttachments } from "./attachments";
import { hideCompanionWallet, walletHiddenFor } from "./trip-sharing";
import { familyChatMember } from "./trip-group-identity";
import { getAppPrefs } from "./app-prefs-store";
import { getPlan } from "./account-plan-store";
import { mayServeCompanionClients } from "./account-limits";
import { tripTimeZone } from "./trip-timezone";
import { withKeptLang } from "./keep-trip-lang";
import { readShareExpiry, shareExpiryPassed } from "./share-expiry";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { recordTripShareOpenThin } from "./trip-app-cache";
import { withDocumentLang } from "./document-lang";

type AssetsLike = { fetch(request: Request): Promise<Response> };
type Lang = "en" | "es" | "he";

type TravelerShareRecord = {
  ownerEmail: string;
  tripId: string;
  travelerId: string;
  invitedEmail?: string;
  personal?: boolean;
};

type ShareRecord = { ownerEmail?: string; kind?: string };

export type TripAppDecision =
  | { kind: "fallback" }
  | { kind: "redirect"; location: string }
  | { kind: "shell"; lang: Lang; sample: boolean; status?: 200 | 404 };

const APP_PATH = /^\/(t|i)\/([^/]+)\/app\/?$/;

function cookieJar(header: string | null) {
  const map = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name || map.has(name)) continue;
    const raw = part.slice(eq + 1).trim();
    try { map.set(name, decodeURIComponent(raw)); } catch { map.set(name, raw); }
  }
  return {
    get: (name: string) => {
      const value = map.get(name);
      return value === undefined ? undefined : { value };
    },
    getAll: () => Array.from(map.entries(), ([name, value]) => ({ name, value })),
  };
}

function langOf(url: URL): Lang {
  const lang = url.searchParams.get("lang");
  return lang === "es" || lang === "he" ? lang : "en";
}

function allowedQuery(url: URL): boolean {
  let seenLang = false;
  let seenScreen = false;
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "lang" && !seenLang && (value === "en" || value === "es" || value === "he")) { seenLang = true; continue; }
    if (key === "screen" && !seenScreen && (value === "alerts" || value === "messages")) { seenScreen = true; continue; }
    return false;
  }
  return true;
}

function markOrganizerTraveler(itin: Itinerary, ownerEmail: string): Itinerary {
  const owner = ownerEmail.trim().toLowerCase();
  if (!itin.travelers?.length || !owner) return itin;
  return { ...itin, travelers: itin.travelers.map((t) => (t.id === "organizer" || t.email?.trim().toLowerCase() === owner ? { ...t, isOrganizer: true } : t)) };
}

async function shareKind(shareId: string): Promise<string | null> {
  const rec = await readJson<ShareRecord>(shareKey(shareId));
  if (!rec?.ownerEmail) return null;
  return rec.kind === "client" || rec.kind === "self" ? rec.kind : "client";
}

async function loadTraveler(shareId: string, viewerEmail: string | null, grant: { ownerEmail: string; tripId: string; travelerId: string } | null) {
  const rec = await readJson<TravelerShareRecord>(travelerShareKey(shareId));
  if (!rec) return null;
  const viewer = normalizeId(viewerEmail ?? "");
  const granted = Boolean(grant && grant.ownerEmail === rec.ownerEmail && grant.tripId === rec.tripId && grant.travelerId === rec.travelerId);
  if (!granted && (!viewer || (rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== rec.invitedEmail))) return null;
  const [data, record] = await Promise.all([getAccountData(rec.ownerEmail), getAccountRecord(rec.ownerEmail)]);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  const traveler = trip?.itinerary.travelers?.find((p) => p.id === rec.travelerId);
  if (!trip || !traveler || trip.travelerShares?.[traveler.id] !== shareId) return null;
  if (!granted && rec.invitedEmail && normalizeId(traveler.email ?? "") !== rec.invitedEmail) return null;
  if (!granted && !rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== normalizeId(traveler.email ?? "")) return null;
  const personal = Boolean(rec.invitedEmail || rec.personal || granted);
  const source = trip.travelerPublication?.itinerary ?? trip.itinerary;
  return {
    ownerEmail: rec.ownerEmail,
    tripId: rec.tripId,
    traveler,
    walletKey: `traveler:${trip.travelerWalletKeys?.[traveler.id] ?? shareId}`,
    itinerary: personal
      ? travelerAttachments(markOrganizerTraveler(source, rec.ownerEmail), traveler.id)
      : withoutAttachments(markOrganizerTraveler(source, rec.ownerEmail)),
    pictures: sharedTripPictures(redactForTraveler(source, traveler.id, { individual: true })),
    alerts: trip.travelerPublication?.alerts ?? [],
    internalChatKey: personal ? shareId : trip.shareId,
    privateInvite: personal,
    hasDetailsRequest: Object.values(trip.formTemplate?.collection?.assignments ?? {}).includes(traveler.id),
    ownerName: record?.name,
    advisor: trip.advisor?.trim() ?? "",
    alertsAll: trip.alerts ?? [],
  };
}

async function loadSharedItinerary(shareId: string, viewerEmail: string | null) {
  const share = await readJson<ShareRecord>(shareKey(shareId));
  const ownerEmail = share?.ownerEmail;
  if (!ownerEmail || (share?.kind === "self" && normalizeId(viewerEmail ?? "") !== ownerEmail)) return null;
  if (normalizeId(viewerEmail ?? "") !== ownerEmail && shareExpiryPassed(await readShareExpiry(shareId))) return null;
  const [data, record] = await Promise.all([getAccountData(ownerEmail), getAccountRecord(ownerEmail)]);
  const trip = withTrips(data).trips.find((t) => t.shareId === shareId);
  if (share?.kind === "self" && !trip) return null;
  const itinerary = trip?.travelerPublication?.itinerary ?? trip?.itinerary ?? data.itinerary;
  if (!itinerary) return null;
  return {
    itinerary: travelerAttachments(normalizeId(viewerEmail ?? "") === ownerEmail ? markOrganizerTraveler(itinerary, ownerEmail) : redactForTraveler(markOrganizerTraveler(itinerary, ownerEmail), "", { individual: true })),
    ownerEmail,
    tripId: trip?.id,
    alerts: trip?.alerts ?? [],
  };
}

function viewerOf(request: Request): string | null {
  const jar = cookieJar(request.headers.get("cookie"));
  return readSessionEmail(jar.get(accountCookieName())?.value) || null;
}


const companionCache = new Map<string, unknown>();
function cheapItinerarySig(itinerary: Itinerary): string {
  const parts: string[] = [itinerary.title ?? "", itinerary.startDate ?? "", itinerary.endDate ?? "", String((itinerary.notes ?? "").length)];
  for (const f of itinerary.flights ?? []) parts.push(f.id ?? "", f.date ?? "", f.departTime ?? "", f.arriveTime ?? "", f.from ?? "", f.to ?? "");
  for (const l of itinerary.lodging ?? []) parts.push(l.id ?? "", l.name ?? "", l.checkIn ?? "", l.checkOut ?? "");
  for (const a of itinerary.activities ?? []) parts.push(a.id ?? "", a.name ?? "", a.date ?? "", a.startTime ?? "", a.address ?? "");
  for (const t of itinerary.travelers ?? []) parts.push(t.id ?? "", t.name ?? "");
  return parts.join("|");
}
async function cachedCompanion(itinerary: Itinerary, options: Record<string, unknown>) {
  const { buildCompanionFromItinerary } = await import("./companion-build");
  const key = cheapItinerarySig(itinerary) + "|" + JSON.stringify(options);
  const hit = companionCache.get(key);
  if (hit) return { ...(hit as object) } as Awaited<ReturnType<typeof buildCompanionFromItinerary>>;
  const trip = await buildCompanionFromItinerary(itinerary, options as Parameters<typeof buildCompanionFromItinerary>[1]);
  if (trip) {
    if (companionCache.size > 40) companionCache.clear();
    companionCache.set(key, trip);
  }
  return trip;
}

export function tripAppPath(url: URL): { kind: "t" | "i"; shareId: string } | null {
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const match = APP_PATH.exec(path);
  if (!match) return null;
  return { kind: match[1] as "t" | "i", shareId: decodeURIComponent(match[2]) };
}

export async function decideTripApp(request: Request): Promise<TripAppDecision> {
  if (request.method !== "GET") return { kind: "fallback" };
  const url = new URL(request.url);
  const route = tripAppPath(url);
  if (!route) return { kind: "fallback" };
  if (request.headers.get("rsc") || request.headers.get("next-router-prefetch") || url.searchParams.has("_rsc")) return { kind: "fallback" };
  if (!allowedQuery(url)) return { kind: "fallback" };
  if (brandFromRequestHeaders(request.headers) !== "itineraries") return { kind: "fallback" };
  const lang = langOf(url);
  const screen = url.searchParams.get("screen");
  const viewer = viewerOf(request);
  const jar = cookieJar(request.headers.get("cookie"));
  const codesOn = travelerCodesEnabled();

  if (route.kind === "i" && route.shareId === SAMPLE_TRIP_CODE) return { kind: "shell", lang, sample: true };

  if (route.kind === "t") {
    const codeHolder = codesOn ? await webTravelerForDoor(jar, route.shareId).catch(() => null) : null;
    const viewerShared = await loadTraveler(route.shareId, viewer, null);
    const shared = viewerShared ?? (codeHolder ? await loadTraveler(route.shareId, null, grantOf(codeHolder)) : null);
    if (!shared) {
      if (!viewer && codesOn) return { kind: "redirect", location: withKeptLang(`/t/${encodeURIComponent(route.shareId)}/who`, lang === "en" ? undefined : lang) };
      if (!viewer) {
        const next = `/t/${encodeURIComponent(route.shareId)}/app${screen === "messages" || screen === "alerts" ? `?screen=${screen}` : ""}`;
        return { kind: "redirect", location: `/login?next=${encodeURIComponent(next)}` };
      }
      return { kind: "shell", lang, sample: false, status: 404 };
    }
    return { kind: "shell", lang, sample: false };
  }

  const shared = await loadSharedItinerary(route.shareId, viewer);
  if (!shared) {
    if (!viewer && (await shareKind(route.shareId)) === "self") {
      return { kind: "redirect", location: codesOn ? withKeptLang(`/i/${encodeURIComponent(route.shareId)}/who`, lang === "en" ? undefined : lang) : `/login?next=${encodeURIComponent(withKeptLang(`/i/${route.shareId}/app`, lang === "en" ? undefined : lang))}` };
    }
    return { kind: "redirect", location: withKeptLang(`/t/${encodeURIComponent(route.shareId)}/app`, lang === "en" ? undefined : lang) };
  }
  const organizer = Boolean(viewer && shared.tripId && shared.ownerEmail === viewer);
  if (codesOn && !organizer && shared.tripId) {
    const mine = (await webTravelers(jar).catch(() => [])).find((t) => t.ownerEmail === shared.ownerEmail && t.tripId === shared.tripId && t.travelerShareId);
    if (mine) return { kind: "redirect", location: withKeptLang(`/t/${encodeURIComponent(mine.travelerShareId!)}/app`, lang === "en" ? undefined : lang) };
  }
  return { kind: "shell", lang, sample: false };
}

function shellAsset(lang: Lang): string {
  return lang === "en" ? "/_wg-prerendered/static-variant/trip-app.html" : `/_wg-prerendered/static-variant/trip-app/${lang}.html`;
}


export async function serveLightTripApp(request: Request, assets: AssetsLike | undefined, waitUntil: (p: Promise<unknown>) => void): Promise<Response | null> {
  const decision = await decideTripApp(request);
  if (decision.kind === "fallback") return null;
  if (decision.kind === "redirect") {
    return new Response(null, { status: 307, headers: { location: decision.location, "cache-control": "private, no-store", "x-wg-trip-app": "light" } });
  }
  if (!assets) return null;
  const url = new URL(request.url);
  const res = await assets.fetch(new Request(new URL(shellAsset(decision.lang), url.origin)));
  if (!res.ok) return null;
  let html = await res.text();
  if (!html.includes("wg-trip-app-shell")) return null;
  if (decision.lang !== "en") html = withDocumentLang(html, decision.lang);
  return new Response(html, {
    status: decision.status ?? 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-wg-trip-app": "shell",
      vary: "Cookie",
    },
  });
}

async function noteOpen(shareId: string, ownerEmail: string, viewerEmail: string | null, waitUntil?: (p: Promise<unknown>) => void) {
  const viewerRecord = viewerEmail ? await getAccountRecord(viewerEmail).catch(() => null) : null;
  const ownerRecord = await getAccountRecord(ownerEmail).catch(() => null);
  const job = recordTripShareOpenThin({
    route: { shareId },
    ownerEmail,
    viewerEmail,
    viewerRecord,
    ownerRecord,
  } as Parameters<typeof recordTripShareOpenThin>[0]).catch(() => undefined);
  if (waitUntil) waitUntil(job);
  else await job;
}

export async function serveTripAppBootstrap(request: Request, waitUntil?: (p: Promise<unknown>) => void): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/trip-app/bootstrap" || request.method !== "GET") return null;
  const kind = url.searchParams.get("kind");
  const shareId = url.searchParams.get("share")?.trim() ?? "";
  if ((kind !== "t" && kind !== "i") || !shareId) return Response.json({ error: "Which trip?" }, { status: 400 });
  const lang = langOf(url);
  const screen = url.searchParams.get("screen");
  const viewer = viewerOf(request);
  const jar = cookieJar(request.headers.get("cookie"));
  const codesOn = travelerCodesEnabled();
  const brand = brandFromRequestHeaders(request.headers);

  if (kind === "i" && shareId === SAMPLE_TRIP_CODE) {
    const trip = await cachedCompanion(SAMPLE_ITINERARY, {
      today: SAMPLE_ITINERARY.startDate,
      tripName: SAMPLE_ITINERARY.title,
      kosher: brand !== "itineraries",
    }).catch(() => null);
    if (!trip) return Response.json({ redirect: "/sample-itinerary" }, { status: 200 });
    const outbound = trip.walletGroups.flatMap((group) => group.rows).find((row) => row.id === "sample-out");
    if (outbound) outbound.attachments = [{
      id: "lake-como-demo-pass",
      kind: "boarding-pass",
      name: "Sample boarding pass",
      bytes: 0,
      contentType: "image/svg+xml",
      addedAt: "2026-01-01T00:00:00Z",
      sampleUrl: "/samples/lake-como-boarding-pass.svg",
    }];
    return Response.json({
      sample: true,
      memoryPath: null,
      props: { callLang: lang, trip, travelerPreview: true, travelerGroupCode: SAMPLE_TRIP_CODE, calendarHref: `/i/${SAMPLE_TRIP_CODE}/calendar` },
    }, { headers: { "cache-control": "private, no-store" } });
  }

  if (kind === "t") {
    const codeHolder = codesOn ? await webTravelerForDoor(jar, shareId).catch(() => null) : null;
    const viewerShared = await loadTraveler(shareId, viewer, null);
    const shared = viewerShared ?? (codeHolder ? await loadTraveler(shareId, null, grantOf(codeHolder)) : null);
    const byCode = !viewerShared && Boolean(shared);
    if (!shared) {
      if (!viewer && codesOn) return Response.json({ redirect: withKeptLang(`/t/${encodeURIComponent(shareId)}/who`, lang === "en" ? undefined : lang) });
      if (!viewer) return Response.json({ redirect: `/login?next=${encodeURIComponent(`/t/${encodeURIComponent(shareId)}/app`)}` });
      return Response.json({ unavailable: true });
    }
    const organizer = Boolean(shared.privateInvite && viewer === shared.ownerEmail);
    const label = shared.traveler.family?.trim() || shared.traveler.name;
    const [viewerRecord, ownerPlan, prefs, brandName] = await Promise.all([
      viewer ? getAccountRecord(viewer).catch(() => null) : Promise.resolve(null),
      shared.privateInvite ? Promise.resolve("free" as const) : getPlan(shared.ownerEmail).catch(() => "free" as const),
      getAppPrefs(shared.ownerEmail).catch(() => ({ kosherFeatures: false })),
      shared.privateInvite
        ? Promise.resolve(undefined)
        : import("./business-brand-store").then(({ readBrand }) => readBrand(shared.ownerEmail).catch(() => null)).then((s) => (s?.enabled ? s.name : undefined)),
    ]);
    const viewerRecordName = viewerRecord?.name;
    const hasClientFeatures = shared.privateInvite || mayServeCompanionClients(ownerPlan);
    const redacted = redactForTraveler({ ...emptyItinerary(), ...shared.itinerary }, shared.traveler.id, { individual: true });
    const timeZone = tripTimeZone(redacted);
    const trip = await cachedCompanion(redacted, {
      today: new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
      advisorName: shared.privateInvite ? undefined : shared.advisor || brandName || shared.ownerName,
      client: label,
      kosher: prefs.kosherFeatures,
    });
    if (!trip) return Response.json({ redirect: "/app" });
    const walletHidden = !organizer && viewer !== shared.ownerEmail && shared.tripId
      ? await walletHiddenFor(shared.ownerEmail, shared.tripId, {
          participantId: codeHolder?.participantId ?? null,
          travelerId: shared.traveler.id,
          email: byCode ? codeHolder?.accountEmail ?? viewer ?? null : viewer ?? codeHolder?.accountEmail ?? null,
        }).catch(() => false)
      : false;
    if (walletHidden) Object.assign(trip, hideCompanionWallet(trip));
    if (shared.privateInvite) trip.homeTitle = redacted.title || "Your trip";
    if (!shared.privateInvite && hasClientFeatures) {
      const { paymentForUnit } = await import("./companion-payment");
      const payment = await paymentForUnit(shared.ownerEmail, shared.tripId, travelerUnitKey(shared.traveler), label, shareId).catch(() => undefined);
      if (payment) trip.payment = payment;
    }
    trip.liveAlerts = shared.privateInvite
      ? shared.alerts.map((alert) => {
          if (!alert.targets?.length) return alert;
          const visible = { flight: redacted.flights, lodging: redacted.lodging, activity: redacted.activities };
          const targets = alert.targets.filter(({ kind, id }) => visible[kind]?.some((item) => item.id === id));
          return targets.length === alert.targets.length ? alert : { ...alert, targets, note: "The organizer published changes to the trip." };
        })
      : shared.alertsAll;
    const chat = {
      shareId,
      privateInvite: shared.privateInvite,
      side: organizer ? "advisor" as const : "client" as const,
      advisorName: organizer ? shared.traveler.name : trip.contactName ?? "your organizer",
    };
    const assigned = shared.privateInvite && !organizer && shared.hasDetailsRequest;
    await noteOpen(shareId, shared.ownerEmail, viewer, waitUntil);
    return Response.json({
      memoryPath: organizer ? undefined : `/t/${shareId}/app`,
      props: {
        hideWallet: walletHidden,
        callLang: lang,
        trip,
        accountSignedIn: Boolean(viewer),
        chat: hasClientFeatures ? chat : undefined,
        personalWalletKey: organizer || walletHidden ? undefined : shared.walletKey,
        calendarHref: `/t/${encodeURIComponent(shareId)}/calendar`,
        travelerGroupCode: shared.internalChatKey ? shareId : undefined,
        pictures: tripPictureUrls(shared.pictures, shareId),
        travelerInvite: shared.privateInvite,
        familyChatAccess: shared.privateInvite ? "account" : "invite-required",
        coOrganizerEditHref: shared.privateInvite && shared.traveler.participantRole === "co-organizer" ? `/t/${encodeURIComponent(shareId)}/edit` : undefined,
        detailsHref: assigned ? `/form/${encodeURIComponent(shareId)}` : undefined,
        identityShare: byCode ? shareId : undefined,
        familyMemberId: byCode && codeHolder ? codeHolder.participantId : shared.privateInvite && viewer ? familyChatMember(shared.ownerEmail, shared.tripId, viewer, organizer ? (viewerRecordName ?? "Trip organizer") : shared.traveler.name).id : undefined,
        travelerName: organizer ? viewerRecordName : byCode && codeHolder ? codeHolder.name : shared.traveler.name,
        tripTimeZone: timeZone,
        pushPublicKey: process.env.VAPID_PUBLIC_KEY,
        syncedAt: new Date().toISOString(),
        initialScreen: screen === "alerts" ? "alerts" : screen === "messages" || organizer ? "messages" : undefined,
      },
    }, { headers: { "cache-control": "private, no-store" } });
  }

  const shared = await loadSharedItinerary(shareId, viewer);
  if (!shared) return Response.json({ redirect: withKeptLang(`/t/${encodeURIComponent(shareId)}/app`, lang === "en" ? undefined : lang) });
  const organizer = Boolean(viewer && shared.tripId && shared.ownerEmail === viewer);
  const itinerary = { ...emptyItinerary(), ...shared.itinerary };
  const timeZone = tripTimeZone(itinerary);
  const trip = await cachedCompanion(itinerary, {
    today: new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
    kosher: brand === "kosher",
  });
  if (!trip) return Response.json({ redirect: withKeptLang(`/i/${encodeURIComponent(shareId)}`, lang === "en" ? undefined : lang) });
  if (shared.tripId) trip.liveAlerts = shared.alerts;
  const walletHidden = !organizer && shared.tripId && viewer
    ? await walletHiddenFor(shared.ownerEmail, shared.tripId, { email: viewer }).catch(() => false)
    : false;
  if (walletHidden) Object.assign(trip, hideCompanionWallet(trip));
  const viewerRecord = viewer ? await getAccountRecord(viewer) : null;
  await noteOpen(shareId, shared.ownerEmail, viewer, waitUntil);
  return Response.json({
    memoryPath: `/i/${shareId}/app`,
    props: {
      hideWallet: walletHidden,
      callLang: lang,
      trip,
      accountSignedIn: Boolean(viewer),
      travelerGroupCode: shareId,
      familyChatAccess: organizer ? "account" : "invite-required",
      whoHref: codesOn && !organizer && shared.tripId ? withKeptLang(`/i/${encodeURIComponent(shareId)}/who`, lang === "en" ? undefined : lang) : undefined,
      familyMemberId: organizer && viewer && shared.tripId ? familyChatMember(shared.ownerEmail, shared.tripId, viewer, viewerRecord?.name ?? "Trip organizer").id : undefined,
      initialScreen: screen === "messages" && organizer ? "messages" : undefined,
      travelerName: organizer ? viewerRecord?.name : undefined,
      tripTimeZone: timeZone,
      syncedAt: new Date().toISOString(),
      pictures: tripPictureUrls(sharedTripPictures(shared.itinerary), shareId),
      personalWalletKey: walletHidden ? undefined : `trip:${shareId}`,
      calendarHref: `/i/${encodeURIComponent(shareId)}/calendar`,
    },
  }, { headers: { "cache-control": "private, no-store" } });
}

export { recordTripShareOpenThin };
