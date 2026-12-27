const tripsHot = new Map<string, { at: number; body: string }>();
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  accountCookieName,
  createTrip,
  deleteTrip,
  duplicateTrip,
  ensureTripShare,
  getCurrentAccountData,
  getTrips,
  listTravelerInvites,
  withLinkOpens,
  importTrip,
  renameTrip,
  resolveBusinessOwner,
  setTripAdvisor,
  setTripAutoReminders,
  setTripClient,
  setTripCommission,
  stopTripShare,
  switchTrip,
} from "@/lib/account-store";
import { mayServeCompanionClients, mayViewPipelineAnalytics } from "@/lib/account-limits";
import { mayOpenTripInApp, whyTripIsNotInApp } from "@/lib/companion-access";
import { releaseDeletedTripPasses, spendTripPass } from "@/lib/trip-pass-store";
import { PLAN_LABELS } from "@/lib/account-plans";
import { getPlan } from "@/lib/account-plan-store";
import { sameOrigin } from "@/lib/secure-access";
import { parseAccountSession } from "@/lib/account-session";
import { accountCacheVersion } from "@/lib/account-cache-version";
import { normalizeId } from "@/lib/account-core";
import type { Itinerary } from "@/data/itinerary";

export const dynamic = "force-dynamic";

/**
 * Whose trips this request actually operates on — the business a staff login
 * is linked to, or the signed-in account itself when there is no such link.
 * See lib/account-store.ts's resolveBusinessOwner.
 */
async function signedInEmail() {
  const cookieStore = await cookies();
  const account = await getCurrentAccountData(cookieStore.get(accountCookieName())?.value);
  return account?.email ? resolveBusinessOwner(account.email) : null;
}

async function sha256Cookie(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const tripsByCookie = new Map<string, { at: number; body: string }>();

export async function GET(request: NextRequest) {
  const cookie = (await cookies()).get(accountCookieName())?.value ?? "";
  const sessionEmail = parseAccountSession(cookie);
  if (!sessionEmail) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const dataVersion = await accountCacheVersion(normalizeId(await resolveBusinessOwner(sessionEmail)));
  const cookieKey = cookie + "\n" + new URL(request.url).search + "\n" + dataVersion;
  const early = cookie ? tripsByCookie.get(cookieKey) : undefined;
  if (early && Date.now() - early.at < 20_000) {
    return new NextResponse(early.body, { status: 200, headers: { "content-type": "application/json", "cache-control": "private, no-store", "x-wg-trips-cache": "hit" } });
  }
  const edge = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const edgeKey = cookie ? "https://trips-cache.whiteglove.internal/" + await sha256Cookie(cookieKey) : "";
  if (edge && edgeKey) {
    const hit = await edge.match(edgeKey);
    if (hit) {
      const body = await hit.text();
      if (tripsByCookie.size > 40) tripsByCookie.clear();
      tripsByCookie.set(cookieKey, { at: Date.now(), body });
      return new NextResponse(body, { status: 200, headers: { "content-type": "application/json", "cache-control": "private, no-store", "x-wg-trips-cache": "hit" } });
    }
  }
  const email = await signedInEmail();
    if (!email) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const hotKey = email + "\n" + new URL(request.url).search + "\n" + dataVersion;
  const hot = tripsHot.get(hotKey);
  if (hot && Date.now() - hot.at < 20_000) {
    return new NextResponse(hot.body, { status: 200, headers: { "content-type": "application/json", "cache-control": "private, no-store", "x-wg-trips-cache": "hit" } });
  }
  // withLinkOpens rather than getTrips: the trip list draws its "opened / not
  // opened yet" line from this, worked out on the server in the trip's own
  // timezone.
  const trips = await withLinkOpens(email);
  // AND HEAL A PASS LEFT ON A TRIP THAT IS GONE. Releasing orphans used to run
  // only when a trip was deleted, so a pass orphaned any other way — a trip
  // deleted between paying and the webhook landing, an id that was never this
  // account's — stayed spent on nothing for ever, with the account page
  // insisting every pass was on a trip. This read already has the live trip
  // ids in hand, so it costs one lookup and writes only when something needs
  // handing back.
  await releaseDeletedTripPasses(email, trips.map((trip) => trip.id)).catch(() => {});
  const today = new Date().toISOString().slice(0, 10);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const filter = url.searchParams.get("filter") ?? "";
  const listed = trips.map((trip) => {
    const status = !trip.startDate || !trip.endDate ? "undated" : trip.endDate < today ? "past" : trip.startDate > today ? "upcoming" : "in_progress";
    return {
      ...trip,
      status,
      draft: !trip.shared,
      sharedWithMe: false,
      destination: trip.name,
      canEdit: true,
      openUrl: `/itinerary?trip=${encodeURIComponent(trip.id)}`,
      editUrl: `/itinerary?trip=${encodeURIComponent(trip.id)}`,
    };
  });
  const inbox = await listTravelerInvites(email).catch(() => ({ invites: [] as { shareId: string; title: string }[], hasMore: false }));
  const shared = inbox.invites.map((invite) => ({
    id: invite.shareId,
    name: invite.title || "Shared trip",
    status: "undated",
    draft: false,
    sharedWithMe: true,
    destination: invite.title || "Shared trip",
    canEdit: false,
    openUrl: `/t/${encodeURIComponent(invite.shareId)}/app`,
    editUrl: `/t/${encodeURIComponent(invite.shareId)}/app`,
    startDate: "",
    endDate: "",
  }));
  const combined = filter === "shared" ? shared : filter ? listed : [...listed, ...shared];
  const visible = combined.filter((trip) => {
    if (filter === "drafts" && !trip.draft) return false;
    if (filter === "shared" && !trip.sharedWithMe) return false;
    if ((filter === "upcoming" || filter === "in_progress" || filter === "past") && trip.status !== filter) return false;
    if (!q) return true;
    return [trip.name, trip.destination, trip.startDate, trip.endDate].some((value) => (value ?? "").toLowerCase().includes(q));
  });
  const payload = JSON.stringify({ trips: visible, activeId: trips.find((t) => t.active)?.id ?? null });
  if (tripsHot.size > 40) tripsHot.clear();
  tripsHot.set(hotKey, { at: Date.now(), body: payload });
  if (cookie) {
    if (tripsByCookie.size > 40) tripsByCookie.clear();
    tripsByCookie.set(cookieKey, { at: Date.now(), body: payload });
    if (edge && edgeKey) {
      await edge.put(edgeKey, new Response(payload, { headers: { "cache-control": "max-age=20", "content-type": "application/json" } }));
    }
  }
  return new NextResponse(payload, { status: 200, headers: { "content-type": "application/json", "cache-control": "private, no-store", "x-wg-trips-cache": "miss" } });
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "That request did not come from this site." }, { status: 403 });
  }
  const email = await signedInEmail();
  if (!email) return NextResponse.json({ error: "Please log in first." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as
    | {
        action?: string;
        id?: string;
        name?: string;
        client?: string;
        advisor?: string;
        itinerary?: Itinerary;
        commissionCents?: number | null;
        commissionCurrency?: string;
        autoReminders?: boolean;
      }
    | null;

  switch (body?.action) {
    case "create": {
      const result = await createTrip(email, body.name);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "import": {
      // Adding a shared trip. It becomes a trip of its own; nothing already in
      // the account is touched.
      if (!body.itinerary) return NextResponse.json({ ok: false, error: "Nothing to add." }, { status: 400 });
      const result = await importTrip(email, body.itinerary, body.name);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "rename": {
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      const result = await renameTrip(email, body.id, body.name ?? "");
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "switch": {
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      const result = await switchTrip(email, body.id);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "client": {
      // Naming who a trip is for is part of handing a trip to a client at
      // all — Advisor Starter and up, the same door as the client-serving
      // capability itself (AGENTS.md: "naming a client, sending it, and
      // creating a client code all need Advisor Starter or Advisor Pro").
      // Checked here rather than only in the panel, because a hidden field
      // is not a closed door.
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      if (!mayServeCompanionClients(await getPlan(email))) {
        return NextResponse.json(
          { ok: false, error: `Planning trips for named clients is part of ${PLAN_LABELS.starter} and up.` },
          { status: 403 },
        );
      }
      const result = await setTripClient(email, body.id, body.client ?? "");
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "advisor": {
      // The agent the client is dealing with — the name the trip carries, shown
      // in the app. Same door as naming the client, above.
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      if (!mayServeCompanionClients(await getPlan(email))) {
        return NextResponse.json(
          { ok: false, error: `Putting an advisor on a trip is part of ${PLAN_LABELS.starter} and up.` },
          { status: 403 },
        );
      }
      const result = await setTripAdvisor(email, body.id, body.advisor ?? "");
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "auto-reminders": {
      // Automatic "you're leaving soon" / "a balance is still due" messages
      // to the CLIENT — same door as naming one, above: this only exists on
      // a trip that can be handed to a client at all.
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      if (!mayServeCompanionClients(await getPlan(email))) {
        return NextResponse.json(
          { ok: false, error: `Automatic reminders are part of ${PLAN_LABELS.starter} and up.` },
          { status: 403 },
        );
      }
      const result = await setTripAutoReminders(email, body.id, Boolean(body.autoReminders));
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "commission": {
      // The advisor's own record of what a trip earned them — the same
      // Pro-only door as the pipeline's business-at-a-glance numbers, since
      // this is business bookkeeping rather than something a traveler
      // planning their own trip has any reason to see.
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      if (!mayViewPipelineAnalytics(await getPlan(email))) {
        return NextResponse.json(
          { ok: false, error: `Recording commission is part of ${PLAN_LABELS.pro}.` },
          { status: 403 },
        );
      }
      // Both undefined (the field left off entirely) and null clear the
      // amount — only an actual number is validated as one.
      const cents = body.commissionCents ?? null;
      if (cents !== null && (!Number.isFinite(cents) || cents < 0)) {
        return NextResponse.json({ ok: false, error: "That doesn't look like an amount." }, { status: 400 });
      }
      const result = await setTripCommission(email, body.id, cents, body.commissionCurrency ?? "USD");
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "app-code": {
      /**
       * THIS TRIP, ON MY OWN PHONE.
       *
       * The other half of "share" below. That one makes a code an adviser
       * SENDS to a client; this one makes the code somebody keeps for
       * themselves, and it is what a Trip Pass buys. It is deliberately one
       * action rather than two: spending the pass and getting the code are the
       * same intention, and splitting them would leave a pass spent on a trip
       * with no way in.
       *
       * The code is marked "self" (ShareKind in lib/account-store.ts), which
       * is what keeps Messages off it — there is nobody on the other end.
       */
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      const appPlan = await getPlan(email);
      if (!(await mayOpenTripInApp(email, appPlan, body.id))) {
        const spent = await spendTripPass(email, body.id);
        if (!spent.ok && spent.reason === "none_left") {
          return NextResponse.json({ ok: false, error: whyTripIsNotInApp(appPlan), needsPass: true }, { status: 403 });
        }
        if (!spent.ok && spent.reason === "storage") {
          return NextResponse.json({ ok: false, error: "That could not be saved just now." }, { status: 503 });
        }
      }
      const code = await ensureTripShare(email, body.id, "self");
      if (!code) return NextResponse.json({ ok: false, error: "Could not create the code." }, { status: 503 });
      return NextResponse.json({ ok: true, code, trips: await getTrips(email) });
    }
    case "share":
    case "unshare": {
      // The client's per-trip code, locked to this one trip. Advisor Starter
      // and up: handing a trip to a client is the client-serving capability
      // (mayServeCompanionClients), even though the app it opens is now every
      // paid plan (companionApp). One Trip uses the app for its own trip;
      // only Starter and up creates a code to send a client.
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      if (!mayServeCompanionClients(await getPlan(email))) {
        return NextResponse.json(
          { ok: false, error: `Handing a trip to a client is part of ${PLAN_LABELS.starter} and up.` },
          { status: 403 },
        );
      }
      if (body.action === "unshare") {
        const ok = await stopTripShare(email, body.id);
        if (!ok) return NextResponse.json({ ok: false, error: "Could not stop that." }, { status: 400 });
      } else if (!(await ensureTripShare(email, body.id))) {
        return NextResponse.json({ ok: false, error: "Could not create the link." }, { status: 503 });
      }
      const trips = await getTrips(email);
      return NextResponse.json({ ok: true, trips });
    }
    case "duplicate": {
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      const result = await duplicateTrip(email, body.id);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    case "delete": {
      if (!body.id) return NextResponse.json({ ok: false, error: "Name the trip." }, { status: 400 });
      const result = await deleteTrip(email, body.id);
      // A pass spent on a trip that no longer exists is a pass on nothing.
      // Handing it back is not a way to move one — see releaseOrphaned in
      // lib/trip-pass.ts — it is the difference between a purchase and a
      // deleted row taking somebody's money with it.
      if (result.ok) {
        await releaseDeletedTripPasses(email, (await getTrips(email)).map((t) => t.id)).catch(() => {});
      }
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    default:
      return NextResponse.json({ ok: false, error: "Say what to do with the trip." }, { status: 400 });
  }
}
