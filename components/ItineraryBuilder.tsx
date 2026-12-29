"use client";

import { addUnknownDay, applyKnownDates, startDatesUnknown } from "@/lib/dates-unknown";
import { leadingBlanks, pageWeekLang, rotateWeek, weekStartFor } from "@/lib/week-start";
import { flightJourneyLabel, staySchedule } from "@/lib/schedule-times";

import TripIdentityPanel from "@/components/identity/TripIdentityPanel";
import { normalizeExternalLink } from "@/lib/trip-app-entry";
import TravelerLinkShare from "@/components/companion/TravelerLinkShare";
import Link from "next/link";
import { Icon, type IconName } from "@/components/icons/Icon";
import { searchHref } from "@/lib/travel-tabs";
import { tripBarDates } from "@/lib/trip-bar";
import { useDebouncedSearch } from "@/components/useDebouncedSearch";
import { useOnValueChange } from "@/components/useOnValueChange";
import { useBookingLink } from "@/components/BookingLinkProvider";
import { useSiteLang } from "@/components/GooglePlayBadge";
import { PUBLIC_LANG_COPY } from "@/lib/public-lang-copy";
import { bookingHref } from "@/lib/booking-access";
import { Children, createContext, isValidElement, useContext, useEffect, useMemo, useRef, useState } from "react";
import AddressAutocomplete from "@/components/AddressAutocomplete";
import { DIRECTORY_SEARCH_IS_PUBLIC } from "@/lib/public-access";
import { GUEST_TRIP_KEY } from "@/lib/guest-trip";
import AirportAutocomplete from "@/components/AirportAutocomplete";
import AssistantAnswer from "@/components/AssistantAnswer";
import { useRequireSignIn } from "@/components/SignInGate";
import DateField from "@/components/DateField";
import KosherNearby from "@/components/KosherNearby";
import RoomGroupsPanel from "@/components/RoomGroupsPanel";
import SendToClientPanel from "@/components/SendToClientPanel";
import ShareItineraryPanel from "@/components/ShareItineraryPanel";
import TripProgressStrip, { useDeviceClock } from "@/components/TripProgressStrip";
import { createItinerarySaveQueue, type SaveState } from "@/lib/itinerary-save-queue";
import { applySampleDates } from "@/data/sample-itineraries";
import TravelerDetailsPanel from "@/components/TravelerDetailsPanel";
import TripCompanionCode from "@/components/companion/TripCompanionCode";
import TripSharingPanel from "@/components/TripSharingPanel";
import PublishReview from "@/components/PublishReview";
import TripBudget from "@/components/TripBudget";
import TripPlacesMap from "@/components/TripPlacesMap";
import TripSetupPanel from "@/components/TripSetupPanel";
import SinceLastOpened from "@/components/SinceLastOpened";
import DayMeetingPoint from "@/components/DayMeetingPoint";
import type { Crossing } from "@/lib/border-crossings";
import DayProgress from "@/components/DayProgress";
import DayZmanim from "@/components/DayZmanim";
import { fetchTripZmanim, type TripZmanim } from "@/lib/trip-zmanim";
import type { ZmanimDay } from "@/lib/zmanim-day";
import { borderCostForLegs } from "@/lib/border-legs";
import { documentsForDay, tripDocuments } from "@/lib/trip-documents";
import { borderIsWorthSaying, formatWait } from "@/lib/border-time";
import ShareTripWithSupport from "@/components/ShareTripWithSupport";
import TripSwitcher from "@/components/TripSwitcher";
import type { AttractionResult } from "@/lib/attraction-search";
import type { KeverResult } from "@/lib/kever-search";
import type { LodgingResult } from "@/lib/lodging-search";
import type { PlaceLodgingResult } from "@/lib/hotel-places";
import { directionsBetweenUrl, placeDirectionsUrl } from "@/data/route-utils";
import { moveStop, planRoute } from "@/lib/route-plan";
import { applyTemplate, setupProgress, setupSteps, type TripTemplate } from "@/lib/trip-setup";
import { BUILT_IN_ASSUMPTIONS, type PlannerAssumptions } from "@/data/planner-assumptions";
import { correctedEnd, earliestEnd, rangeIsBackwards } from "@/lib/date-range";
import { TripCoverEditor } from "@/components/TripPictureEditor";
import StopAttachments from "@/components/StopAttachments";
import { PreviewDialog } from "@/components/PreviewDialog";
import PrintableItinerary from "@/components/PrintableItinerary";
import { useViewer } from "@/lib/use-signed-in";
import { fetchRoadTimes, type RoadTimeResult } from "@/lib/road-times";
import { burialSummary, useKeverBurials } from "@/lib/use-kever-burials";
import {
  buildDays,
  emptyItinerary,
  flightArrivalDate,
  flightRouteLabel,
  formatDuration,
  formatKm,
  layoverMinutes,
  nextDate,
  readOvernightFlight,
  summarize,
  travelersOf,
  participantsOf,
  unitsOf,
  unscheduledActivities,
  type Itinerary,
  type ItinActivity,
  type ItinAttachment,
  type ItinFlight,
  type ItinJourney,
  type FlightStop,
  type ItinLodging,
  type ItinTraveler,
  type LodgingType,
  type TravelLeg,
  type DayAdjustment as ItinAdjustment,
} from "@/data/itinerary";
import { addImportedItemsToItinerary, type ImportedItem } from "@/data/smart-import";
import SmartImportPanel from "@/components/SmartImportPanel";


const inputClass = "mt-1 w-full rounded-md border border-[var(--gold-light)] bg-white px-3 py-2 text-sm text-[var(--navy)] shadow-sm focus:border-[var(--gold)] focus:outline-none focus:ring-2 focus:ring-[var(--gold-light)]";
const caption = "text-[10px] font-bold uppercase tracking-[0.12em] text-stone-500";
const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `id-${Math.random().toString(36).slice(2)}`);

type Tab = "flight" | "hotel" | "activity" | "import" | null;

/**
 * A visitor who is not signed in (AGENTS.md, 18 November 2026). They build a
 * trip that lives only in their own browser: nothing is written on our side,
 * and nothing that runs on our server or a paid service is offered — no AI
 * ideas, flight-number lookup, server hotel search, uploads, sharing, smart
 * import or measured road times. Address autocomplete runs in their browser.
 */
const GuestContext = createContext(false);

type ItineraryView = "days" | "calendar";

export default function ItineraryBuilder({ crossings = [], today: serverToday = "", assume = BUILT_IN_ASSUMPTIONS, templates = [], itineraries = false, kosher = false, guest = false }: {
  /** What is known about the borders this trip crosses. Read on the server. */
  crossings?: Crossing[];
  /**
   * Somewhere to start from, built on the server from the vacation
   * destinations that have an outline written for them. Empty is fine: the
   * setup panel simply does not offer templates. See lib/trip-setup.ts.
   */
  templates?: TripTemplate[];
  /** The server's date, for judging how fresh a border check is. */
  today?: string;
  /**
   * The owner's planning figures — how long a day is, how long a stop takes,
   * how fast the driving goes. Read on the server (/admin/planner sets them).
   * The shared view and the printed copy read the same set, so one trip cannot
   * say three different things about the same day.
   */
  assume?: PlannerAssumptions;
  /**
   * True on the White Glove Itineraries brand. That product is not kosher or
   * Jewish travel — it never offers zmanim, the kever directory, or kosher
   * food nearby, whatever a trip's own data happens to hold.
   */
  itineraries?: boolean;
  /**
   * Whether this account turned the kosher & Shabbos layer on — AppPrefs
   * .kosherFeatures, the switch on /account. On the kosher deployment every
   * traveler wants zmanim, so `itineraries` is false there and this is not
   * consulted; on Itineraries it is what decides, instead of the brand deciding
   * for everybody. Off is the default and the honest one for a general product.
   */
  kosher?: boolean;
  /** Not signed in: the trip lives in this browser only. See GuestContext. */
  guest?: boolean;
}) {
  // Zmanim are shown where the product is kosher travel, or where a general
  // account has asked for them. Never merely because a trip holds the data.
  const showZmanimHere = !itineraries || kosher;
  const siteLang = useSiteLang();
  const [itin, setItin] = useState<Itinerary>(emptyItinerary());
  const shownTitle = siteLang !== "en" && itin.title === "My trip" ? (PUBLIC_LANG_COPY[siteLang]["My trip"] ?? itin.title) : itin.title;
  const [draftStatus, setDraftStatus] = useState("");
  const [browserDraft, setBrowserDraft] = useState<Itinerary | null>(null);
  const [savingBrowserDraft, setSavingBrowserDraft] = useState(false);
  useEffect(() => {
    if (guest || !itineraries) return;
    const load = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem(GUEST_TRIP_KEY);
        if (raw && sessionStorage.getItem("wg-guest-itinerary-imported") === raw) {
          localStorage.removeItem(GUEST_TRIP_KEY);
        } else if (raw) setBrowserDraft({ ...emptyItinerary(), ...JSON.parse(raw) });
      } catch {
        // Blocked or malformed storage leaves the saved account trips available.
      }
    }, 0);
    return () => window.clearTimeout(load);
  }, [guest, itineraries]);
  const [tab, setTab] = useState<Tab>(null);
  // ?import=1 (the "Booked already?" links on Book and the samples) opens Smart
  // Import straight away for a signed-in traveler. After mount, so the server
  // and the browser draw the same first frame.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("import") !== "1") return;
    const open = window.setTimeout(() => setTab("import"), 0);
    return () => window.clearTimeout(open);
  }, [guest]);
  // Which flight the top form is editing, if any. Null means adding a new one.
  const [editingFlightId, setEditingFlightId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadedKey, setLoadedKey] = useState(-1);
  const [loadError, setLoadError] = useState<{ key: number; message: string } | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveQueue] = useState(() => createItinerarySaveQueue<{ itinerary: Itinerary; tripId?: string }>(async (value) => {
    const response = await fetch("/api/account/itinerary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    if (!response.ok) throw new Error("Could not save itinerary");
  }, setSaveState));
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (saveQueue.hasUnsaved()) { event.preventDefault(); event.returnValue = ""; }
    };
    const beforeNavigate = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (saveQueue.hasUnsaved() && link && link.target !== "_blank" && !link.getAttribute("href")?.startsWith("#")) {
        event.preventDefault(); event.stopPropagation();
        document.getElementById("itinerary-save-status")?.scrollIntoView({ block: "center" });
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", beforeNavigate, true);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", beforeNavigate, true); };
  }, [saveQueue]);
  const [planning, setPlanning] = useState(false);
  const [planNote, setPlanNote] = useState("");
  // Bumped when the traveler opens a different trip, so the loader runs again.
  const [reloadKey, setReloadKey] = useState(0);
  const [editingLodgingId, setEditingLodgingId] = useState<string | null>(null);
  const [unscheduledOpen, setUnscheduledOpen] = useState(true);
  // Which trip is loaded, so a per-traveler access link can be requested for
  // it. Read once off the load response; the itinerary itself carries no id.
  const [tripId, setTripId] = useState<string | null>(null);
  const [detailsSummary,setDetailsSummary]=useState<{tripId:string;complete:number;total:number}|null>(null);
  // The add/edit form sits at the top of the builder, while the flights and
  // hotels it edits are listed further down. Pressing Edit down there opens the
  // top form — so bring it into view, or it reads as nothing happening.
  const editFormRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editingFlightId || editingLodgingId) {
      editFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [editingFlightId, editingLodgingId]);
  const [view, setView] = useState<ItineraryView>("days");
  const [tripQuery, setTripQuery] = useState("");
  const [mapVisible, setMapVisible] = useState(false);
  const requireSignIn = useRequireSignIn();

  // The planner is a CRM now, not one long stacked page: with more than one
  // itinerary you land on the LIST of them (mode "list"), press one to edit it
  // (mode "edit"), and a "back to all itineraries" button returns you. With one
  // or none you open straight into it — a list of one is not a list. `mode` is
  // null until the first trips read decides, so the editor does not flash up
  // before the list for somebody who has several.
  //
  // ?list asks for the list whatever the count. That is how the account's
  // "All itineraries" button arrives: somebody who pressed it wants the list —
  // where a trip is renamed, a new one started and a client code read off —
  // and opening their only itinerary's editor instead would ignore what they
  // pressed.
  const askedForList = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("list");
  const openedImport = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("import");
  const openedSample = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("fromSample");
  const [mode, setMode] = useState<"list" | "edit" | "error" | null>(guest ? "edit" : null);
  const [tripsRetry, setTripsRetry] = useState(0);
  useEffect(() => {
    if (guest) return;
    let active = true;
    (async () => {
      let failed = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await fetch("/api/account/trips", { cache: "no-store" });
          if (!active) return;
          if (r.status === 401) {
            setMode((m) => m ?? "edit");
            return;
          }
          if (r.ok) {
            const d = await r.json();
            if (!active) return;
            if (!d?.trips) {
              // Signed out or no store — behave as the single-editor it always was.
              setMode((m) => m ?? "edit");
              return;
            }
            setMode((m) => (m === null || m === "error" ? (askedForList || (d.trips.length >= 2 && !openedSample && !openedImport) ? "list" : "edit") : m));
            return;
          }
          failed = true;
        } catch {
          failed = true;
        }
      }
      if (active && failed) setMode((m) => (m === null || m === "error" ? "error" : m));
    })();
    return () => {
      active = false;
    };
  }, [reloadKey, askedForList, guest, openedSample, openedImport, tripsRetry]);

  // Load. A signed-in traveler's trip comes from their account and nowhere
  // else. A guest's comes from their own browser (GUEST_TRIP_KEY) — the owner's
  // choice for a site that stores nothing for visitors (AGENTS.md, 18 November
  // 2026); the page says plainly that it is kept on this device only.
  useEffect(() => {
    let active = true;
    (async () => {
      if (guest) {
        // The guest's own browser, and nowhere else. Storage can be missing or
        // refused (private windows); then the trip simply starts blank.
        let saved: Itinerary | null = null;
        try {
          const raw = window.localStorage.getItem(GUEST_TRIP_KEY);
          if (raw) saved = JSON.parse(raw) as Itinerary;
        } catch {
          /* no storage — start blank */
        }
        setItin(saved ? { ...emptyItinerary(), ...saved } : emptyItinerary());
        setLoaded(true);
        setLoadedKey(reloadKey);
        return;
      }
      try {
        const res = await fetch("/api/account/itinerary", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (!active) return;
          setItin(data?.itinerary ? { ...emptyItinerary(), ...data.itinerary } : emptyItinerary());
          setTripId(data?.tripId ?? null);
          setLoaded(true);
          setLoadedKey(reloadKey);
          return;
        }
      } catch {
        /* signed out, or offline */
      }
      // A failed read must never turn an existing trip into an editable blank.
      if (active) {
        setLoadError({ key: reloadKey, message: "Could not load your trip. Check your connection or sign in again, then retry." });
      }
    })();
    return () => {
      active = false;
    };
  }, [reloadKey, guest]);

  function persist(next: Itinerary): Promise<boolean> {
    if (loadedKey !== reloadKey) return Promise.resolve(false);
    if (guest) {
      setItin(next);
      try {
        window.localStorage.setItem(GUEST_TRIP_KEY, JSON.stringify(next));
        setSaveState("saved");
      } catch {
        /* storage refused — the trip still works for this visit */
      }
      return Promise.resolve(true);
    }
    let completion = Promise.resolve(false);
    requireSignIn(() => {
      setItin(next);
      completion = saveQueue.enqueue({ itinerary: next, tripId: tripId ?? undefined });
    }, "Sign in to save");
    return completion;
  }

  async function saveBrowserDraft() {
    if (!browserDraft || savingBrowserDraft) return;
    setSavingBrowserDraft(true);
    setDraftStatus("");
    try {
      const response = await fetch("/api/account/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import", itinerary: browserDraft }),
      });
      const result = await response.json();
      if (!response.ok || !result.activeId) throw new Error(result.error || "Could not save the browser draft.");
      try {
        const raw = localStorage.getItem(GUEST_TRIP_KEY);
        if (raw) sessionStorage.setItem("wg-guest-itinerary-imported", raw);
        localStorage.removeItem(GUEST_TRIP_KEY);
      } catch { /* The account copy was saved. */ }
      setBrowserDraft(null);
      setMode("edit");
      setReloadKey((key) => key + 1);
      setDraftStatus("Browser draft saved to your account.");
    } catch (error) {
      setDraftStatus(error instanceof Error ? error.message : "Could not save the browser draft.");
    } finally {
      setSavingBrowserDraft(false);
    }
  }

  async function publishChanges() {
    if (!tripId) return;
    setDraftStatus("Publishing…");
    try {
      const response = await fetch("/api/account/traveler-share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "publish", tripId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not publish changes.");
      setDraftStatus("Changes published. Travelers can keep using their original invites.");
    } catch (error) {
      setDraftStatus(error instanceof Error ? error.message : "Could not publish changes.");
    }
  }

  const set = (patch: Partial<Itinerary>) => persist({ ...itin, ...patch });
  const addFlight = (f: ItinFlight) => persist({ ...itin, flights: [...itin.flights.filter(x => x.id !== f.id), f] });
  // Adds a stay, or replaces the one with the same id. Editing keeps the id, so
  // changing a hotel changes it rather than leaving two on the same night.
  const saveLodging = (l: ItinLodging) => {
    const isNew = !itin.lodging.some((x) => x.id === l.id);
    const completion = persist({
      ...itin,
      lodging: isNew ? [...itin.lodging, l] : itin.lodging.map((x) => (x.id === l.id ? l : x)),
    });
    return completion;
  };
  const addActivity = (a: ItinActivity) => {
    const completion = persist({ ...itin, activities: [...itin.activities.filter(x => x.id !== a.id), a] });
    return completion;
  };
  const removeFlight = (id: string) => persist({ ...itin, flights: itin.flights.filter((x) => x.id !== id) });
  // Editing keeps the id, so the flight is changed rather than swapped for a
  // new one — its connections and its booking reference come with it.
  const updateFlight = (next: ItinFlight) => persist({ ...itin, flights: itin.flights.map((x) => (x.id === next.id ? next : x)) });
  const removeLodging = (id: string) => persist({ ...itin, lodging: itin.lodging.filter((x) => x.id !== id) });
  const removeActivity = (id: string) => persist({ ...itin, activities: itin.activities.filter((x) => x.id !== id) });

  // Smart Import's chosen rows, added in one save — same shape as
  // one batch, across all three arrays at once since
  // a single confirmation can name a flight, a hotel and a car in one go.
  function importSmartImportItems(items: ImportedItem[]) {
    if (items.length) persist(addImportedItemsToItinerary(items, itin));
  }

  // Time at a border is folded into the driving rather than mentioned beside
  // it: the planner used to say "five hours" for a day that takes seven.
  const borderCost = useMemo(
    // The allowance comes from the same assumptions the rest of the day uses,
    // so changing it on /admin/planner moves the border too rather than only
    // the stops.
    () => (serverToday ? borderCostForLegs(crossings, serverToday, assume.borderAllowanceMins) : undefined),
    [crossings, serverToday, assume.borderAllowanceMins],
  );
  // What actually happened today, against the plan. Kept on the itinerary so
  // it saves and shares with everything else — see lib/day-progress.ts.
  function recordAdjustment(adjustment: ItinAdjustment) {
    setItin((prev) => ({ ...prev, adjustments: [...(prev.adjustments ?? []), adjustment] }));
  }
  function clearAdjustments(dayKey: string) {
    setItin((prev) => ({
      ...prev,
      adjustments: (prev.adjustments ?? []).filter((a) => !a.stopId.startsWith(`${dayKey}:`)),
    }));
  }

  const days = useMemo(
    () => (itin.startDate && itin.endDate ? buildDays(itin, borderCost, assume).map((day) => itin.datesUnknown ? { ...day, label: "" } : day) : []),
    [itin, borderCost, assume],
  );
  const summary = useMemo(() => summarize(days), [days]);

  // The day's zmanim, once the traveler has asked for them. Worked out on the
  // server — the calculation carries the whole KosherJava port, and nobody who
  // leaves this off should be made to download it. Asked for again whenever
  // the dates or the places move, because both change the answer.
  //
  // The answer is kept WITH the places it was worked out for. A hotel moved to
  // another city leaves the old times sitting under the same date, and a table
  // of yesterday's city's zmanim is worse than none — so a result whose key no
  // longer matches the trip is simply not read.
  const [zmanim, setZmanim] = useState<{ key: string; days: TripZmanim }>({ key: "", days: {} });
  const zmanimKey = useMemo(
    () =>
      days
        .map((d) => `${d.date}|${d.lodging?.coordinates ?? ""}|${d.activities.map((a) => a.coordinates ?? "").join(",")}`)
        .join(";"),
    [days],
  );
  useEffect(() => {
    if (!showZmanimHere || !itin.showZmanim || !days.length) return;
    let current = true;
    fetchTripZmanim(days).then((result) => {
      if (current) setZmanim({ key: zmanimKey, days: result });
    });
    return () => {
      current = false;
    };
    // days is rebuilt on every keystroke; zmanimKey is what actually moves the
    // times, so the fetch follows that instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itin.showZmanim, zmanimKey, showZmanimHere]);
  const zmanimForToday = showZmanimHere && itin.showZmanim && zmanim.key === zmanimKey ? zmanim.days : null;
  const unscheduled = useMemo(() => unscheduledActivities(itin), [itin]);
  // Who is buried at each beis hachaim on the trip, looked up by slug. Never
  // looked up on Itineraries — that brand has no kever directory to look up.
  const burials = useKeverBurials(itineraries ? [] : itin.activities);
  const hasDates = Boolean(itin.startDate && itin.endDate);
  // Which of the toolbar's buttons is the recommended next move — the same
  // answer the setup checklist gives, so the two never disagree. "Plan my
  // route" leads only while there is something unscheduled for it to place.
  const nextSetup = setupProgress(setupSteps(itin)).next?.id;
  const toolbarButton = (leads: boolean) =>
    leads
      ? "inline-flex min-h-11 items-center rounded-full border border-[var(--navy)] bg-[var(--navy)] px-4 text-xs font-bold text-white transition hover:border-[var(--gold)] hover:bg-[var(--gold)]"
      : "inline-flex min-h-11 items-center rounded-full border border-[var(--gold-light)] bg-white px-3.5 text-xs font-bold text-[var(--navy)] transition hover:border-[var(--gold)] hover:bg-[var(--cream-deep)]";
  // Every distinct family/solo unit on the trip. Only worth asking "who is
  // this for" once there is more than one — an ordinary solo or
  // single-family trip never sees the question at all.
  const units = useMemo(() => unitsOf(itin), [itin]);

  // Boarding passes need an account; without one there is nowhere to keep
  // them that survives closing the browser.
  const viewer = useViewer();

  // Somebody adding a place the site has not got is asked whether they would
  // send it in. Only when signed in — a suggestion needs a name to credit and
  // somebody to ask back, and collecting an address through a pop-up to get
  // them would be worse than not asking at all.

  // The traveler's own date, so the day they are actually on opens first
  // instead of day one. Empty until the browser has said what day it is where
  // they are standing, which is the only place that question has an answer.
  const { today } = useDeviceClock();
  const todayInTrip = days.some((day) => day.date === today) ? today : null;
  const goToToday = (date: string) => {
    document.getElementById(`trip-day-${date}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Arrange the trip from locations the traveler supplied or selected from
  // White Glove's own listings. We do not resolve typed stops through an
  // external map or places service.
  async function planMyRoute() {
    if (!hasDates) { setPlanNote("Set the trip start and end dates first."); return; }
    setPlanning(true);
    const working = itin;
    setPlanNote("Planning the fastest route…");
    const result = planRoute(working, assume);
    let planned = result.itinerary;

    // Replace the straight-line estimates with real road driving times.
    setPlanNote("Getting real driving times…");
    const chains = buildDays(planned, borderCost, assume)
      .map((d) => {
        const legs = d.travelLegs;
        if (!legs.length) return [];
        return [legs[0].fromCoordinates ?? "", ...legs.map((l) => l.toCoordinates ?? "")];
      })
      .filter((chain) => chain.length > 1 && chain.every(Boolean));
    const measured: RoadTimeResult = guest ? { times: {}, sources: {}, engine: null, partial: false } : await fetchRoadTimes(chains, planned.roadTimes ?? {}, planned.startDate);
    const measuredCount = Object.keys(measured.times).length;
    if (measuredCount) {
      planned = {
        ...planned,
        roadTimes: { ...(planned.roadTimes ?? {}), ...measured.times },
        roadTimeSources: { ...(planned.roadTimeSources ?? {}), ...measured.sources },
      };
    }

    persist(planned);
    const stillMissing = result.unplaceable.length;
    setPlanning(false);
    // Say which engine answered. A Google time is the number Maps would give;
    // an OSRM one assumes empty roads, and a traveler deserves to know which
    // of those they are looking at before they build a day around it.
    const timesNote = !measuredCount
      ? measured.partial
        ? " Driving times could not be looked up just now, so the times shown are our own estimates."
        : ""
      : measured.engine === "google"
        ? " Driving times taken from Google Maps for an ordinary day's traffic."
        : " Driving times measured on real roads (no traffic allowance — treat them as a floor).";
    setPlanNote(
      `Route planned${result.placed ? ` — ${result.placed} stop${result.placed > 1 ? "s" : ""} scheduled` : ""}.` +
        timesNote +
        (stillMissing ? ` ${stillMissing} stop${stillMissing > 1 ? "s" : ""} still need a location or a day.` : ""),
    );
    setTimeout(() => setPlanNote(""), 8000);
  }

  // Change any detail of a stop after it's on the route.
  const updateActivity = (updated: ItinActivity) => persist({ ...itin, activities: itin.activities.map((a) => (a.id === updated.id ? updated : a)) });
  const setActivityAttachments = (id: string, attachments: ItinAttachment[]) =>
    persist({ ...itin, activities: itin.activities.map((a) => (a.id === id ? { ...a, attachments } : a)) });

  const moveStopBy = (id: string, direction: -1 | 1) => persist(moveStop(itin, id, direction));
  const scheduleStop = (id: string, date: string) => persist({ ...itin, activities: itin.activities.map((a) => (a.id === id ? { ...a, date, order: undefined } : a)) });

  if (browserDraft) {
    return (
      <section className="space-y-3 rounded-xl border border-[var(--gold-light)] bg-white p-5">
        <h2 className="text-xl font-semibold">Continue your browser draft</h2>
        <p>Save {browserDraft.title?.trim() || "your draft"} to your account to import bookings or invite travelers.</p>
        <button type="button" disabled={savingBrowserDraft} onClick={() => void saveBrowserDraft()} className={toolbarButton(true)}>{savingBrowserDraft ? "Saving…" : "Save to your account"}</button>
        <button type="button" disabled={savingBrowserDraft} onClick={() => { setBrowserDraft(null); setDraftStatus(""); }} className={toolbarButton(false)}>View saved trips</button>
        {draftStatus && <p role="status">{draftStatus}</p>}
      </section>
    );
  }

  // Until the first trips read lands, show nothing rather than flashing the
  // editor at somebody who is about to see the list.
  if (mode === null) {
    return <p className="py-10 text-sm text-stone-500">Loading your itineraries…</p>;
  }

  if (mode === "error") {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-900">
        <p>Your itineraries could not be loaded.</p>
        <button
          type="button"
          onClick={() => {
            setMode(null);
            setTripsRetry((n) => n + 1);
          }}
          className="mt-3 min-h-11 border border-[var(--navy)] px-4 py-2 text-xs font-bold uppercase tracking-[0.08em] text-[var(--navy)]"
        >
          Try again
        </button>
      </div>
    );
  }

  // The index: the list of itineraries by name. Pressing one drills into it.
  if (mode === "list") {
    return (
      <TripSwitcher
        onSwitched={() => setReloadKey((k) => k + 1)}
        onOpen={() => {
          setMode("edit");
          setReloadKey((k) => k + 1);
        }}
      />
    );
  }

  if (loadedKey !== reloadKey) {
    return loadError?.key === reloadKey ? (
      <div role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-900">
        <p>{loadError.message}</p>
        <button type="button" onClick={() => setReloadKey(k => k + 1)} className="mt-3 min-h-11 rounded-md border border-red-800 px-4 font-semibold">Retry loading trip</button>
      </div>
    ) : <p role="status" className="py-10 text-sm text-stone-600">Loading your trip…</p>;
  }

  return (
    <GuestContext.Provider value={guest}>
    <div className={itineraries && hasDates ? "grid items-start gap-5 lg:grid-cols-[200px_minmax(0,1fr)]" : ""}>
    {itineraries && hasDates && <nav aria-label="Trip workspace" className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 lg:sticky lg:top-24 lg:flex-col lg:overflow-visible lg:p-3">
      <p className="hidden px-3 pb-2 pt-2 text-xs font-bold uppercase tracking-wide text-slate-500 lg:block">Trip workspace</p>
      {([{ id: "trip-schedule", label: "Schedule", icon: "list" }, { id: "trip-bookings", label: "Bookings", icon: "plane" }, { id: "trip-documents", label: "Documents", icon: "paperclip" }, { id: "trip-travelers", label: "People", icon: "users" }, { id: "trip-details", label: "More", icon: "pencil" }] as { id:string; label:string; icon:IconName }[]).map(item => <button key={item.label} type="button" onClick={() => { const el = document.getElementById(item.id); if (el instanceof HTMLDetailsElement) el.open = true; el?.scrollIntoView({behavior:"smooth",block:"start"}); }} className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold text-[var(--navy)] hover:bg-slate-100"><Icon name={item.icon} className="size-5 shrink-0"/>{item.label}</button>)}
      <Link href="/packing" className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold hover:bg-slate-100"><Icon name="list" className="size-5"/>Packing checklist</Link>
      <Link href="/itinerary/print" target="_blank" className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold hover:bg-slate-100"><Icon name="paperclip" className="size-5"/>Print / PDF</Link>
    </nav>}
    <div className="min-w-0 space-y-5">
      {/* Back to the index — the planner is a CRM now, one itinerary at a time.
          Always here in edit mode: even with a single itinerary it is the way
          to the list, where a new one is started and the others are managed. */}
      {!guest && <button
        type="button"
        disabled={saveState === "saving" || saveState === "error"}
        onClick={() => setMode("list")}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] decoration-2 underline-offset-4"
      >
        ← Back to all itineraries
      </button>}
      <div id="itinerary-save-status" role="status" aria-live="polite" className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--surface)] px-4 py-3 text-sm">
        <span className="mr-auto font-semibold text-[var(--navy)]">{itin.title?.trim() || "Your trip"}{itin.datesUnknown ? " · Dates unknown" : itin.startDate ? " · " + tripBarDates({ startDate: itin.startDate, endDate: itin.endDate }) : ""}</span>
        {guest && <Link href="/login?next=%2Fitinerary" className="font-semibold underline">Sign in to save this browser draft</Link>}
        {draftStatus && <span>{draftStatus}</span>}
        {saveState === "saving" && <span>Saving…</span>}
        {saveState === "saved" && <span className="text-emerald-800">{guest ? "Saved in this browser" : "Saved to your account"}</span>}
        {saveState === "error" && <><span className="text-red-800">Could not save. Your changes are still here.</span><button type="button" onClick={() => saveQueue.retry()} className="min-h-11 rounded-md border border-red-800 px-3 font-semibold text-red-800">Try again</button><button type="button" onClick={() => { const blob = new Blob([JSON.stringify(itin, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "itinerary-draft.json"; a.click(); URL.revokeObjectURL(url); }} className="min-h-11 rounded-md border border-red-800 px-3 font-semibold text-red-800">Export</button></>}
        {itineraries && !guest && <PublishReview tripId={tripId} onPublish={() => void publishChanges()} disabled={saveState === "saving" || saveState === "error" || draftStatus === "Publishing…"} />}
        {hasDates && <SinceLastOpened itin={itin} tripId={tripId} guest={guest} />}
        {hasDates && (() => { const missing = itin.activities.filter((a) => !/unplanned|free day|open time/i.test(a.name) && (!a.startTime || !(a.address || a.coordinates) || (a.bookedOnSite && !(a.attachments && a.attachments.length)))); if (!missing.length) return null; return <section className="rounded-xl border border-[var(--gold-light)] bg-white p-4" data-testid="missing-information"><h2 className="text-base font-bold text-[var(--navy)]">Missing information</h2><ul className="mt-2 space-y-1 text-sm">{missing.map((a) => <li key={a.id}><button type="button" className="text-left underline decoration-[var(--gold)] underline-offset-2" onClick={() => { const day = document.getElementById("trip-day-" + (a.date ?? "")); if (day instanceof HTMLDetailsElement) day.open = true; day?.scrollIntoView({ block: "start", behavior: "smooth" }); }}>{a.name}: {[!a.startTime ? "no time" : null, !(a.address || a.coordinates) ? "no location" : null, a.bookedOnSite && !(a.attachments && a.attachments.length) ? "no confirmation" : null].filter(Boolean).join(", ")}</button></li>)}</ul></section>; })()}
      {hasDates && <PreviewDialog showLabel label="Preview the whole itinerary" title={itin.title?.trim() || "This trip"}>
          <PrintableItinerary itin={itin} burials={burials} siteBrand={itineraries ? "itineraries" : "kosher"} embedded />
        </PreviewDialog>}
      </div>
      {itineraries && hasDates && <TripBudget key={tripId ?? "guest"} rows={itin.budget ?? []} onChange={budget => set({budget})} />}
      {openedSample && <p className="text-sm text-stone-700">{hasDates ? "Next, add a booking to make this trip your own." : "Next, set your trip dates or add a booking when you’re ready."}</p>}
      {/* How long until it, and once it starts, where in it you are. Above
          everything else, because on the third morning in Kraków it is the
          only part of this page anybody needs. */}
      {hasDates && !itin.datesUnknown && (
      <TripProgressStrip
        startDate={itin.startDate}
        endDate={itin.endDate}
        days={days}
        documentsToday={todayInTrip ? documentsForDay(tripDocuments(itin), todayInTrip).map((d) => d.attachment) : []}
        onGoToToday={goToToday}
      />
      )}

      {/* What this trip still needs, why each one matters, and somewhere real
          to start from. In front of the editor rather than instead of it —
          everything below stays usable with this ignored or collapsed. See
          lib/trip-setup.ts. */}
      <TripSetupPanel
        itineraries={itineraries}
        itin={itin}
        detailsSummary={detailsSummary?.tripId===tripId?detailsSummary:undefined}
        onNext={(step) => {
          if (step === "dates" || step === "travelers") {
            const details = document.getElementById(step === "travelers" ? "trip-travelers" : "trip-details") as HTMLDetailsElement | null;
            if (details) { details.open = true; details.scrollIntoView({ behavior: "smooth", block: "center" }); }
          } else {
            setTab(step === "stay" ? "hotel" : step === "flights" ? "flight" : "activity");
            setEditingFlightId(null);
            setEditingLodgingId(null);
            editFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }}
        templates={templates}
        signedIn={guest ? false : viewer === null ? null : Boolean(viewer.signedIn)}
        onApply={(patch, template) => {
          if (!patch.startDate && !patch.endDate && !itin.startDate && !itin.pendingSampleDates) {
            persist(startDatesUnknown(itin, patch.title));
            return;
          }
          const scheduled = patch.startDate && itin.pendingSampleDates ? applySampleDates(itin, patch.startDate) : itin;
          const base = patch.startDate && scheduled.datesUnknown ? applyKnownDates(scheduled, patch.startDate, patch.endDate || "") : { ...scheduled, ...patch };
          persist(template ? applyTemplate(base, template, uid) : base);
        }}
      />

      {guest && tab === "import" && !hasDates && (
        <section className="mb-4 rounded-xl border border-[var(--gold-light)] bg-white p-4" data-testid="guest-import">
          <h2 className="text-lg font-bold text-[var(--navy)]">Import a booking</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">Sign in to import a confirmation. Your current draft stays on this device.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`/login?next=${encodeURIComponent("/itinerary?import=1")}`} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--navy)] px-4 text-sm font-semibold text-white">Sign in to import</Link>
            <button type="button" onClick={() => setTab(null)} className="inline-flex min-h-11 items-center rounded-xl border border-[var(--gold-light)] px-4 text-sm font-semibold text-[var(--navy)]">Enter manually</button>
          </div>
        </section>
      )}
      {!hasDates && itineraries && (
        <section className="rounded-xl border border-[var(--gold-light)] bg-white p-4">
          <h2 className="mb-2 font-semibold text-[var(--navy)]">Other ways to start</h2>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/sample-itineraries" className="inline-flex min-h-11 items-center font-semibold underline">Browse itinerary templates</Link>
          {guest ? (
            <><Link href="/login?next=%2Fitinerary%3Fimport%3D1" className="inline-flex min-h-11 items-center font-semibold underline">Sign in to import</Link><button type="button" onClick={() => persist(startDatesUnknown(itin, itin.title))} className="inline-flex min-h-11 items-center font-semibold underline">Enter manually</button></>
          ) : tab === "import" ? (
            <SmartImportPanel tripTitle={itin.title} onImport={importSmartImportItems} onCancel={() => setTab(null)} />
          ) : (
            <button type="button" className={toolbarButton(false)} onClick={() => setTab("import")}>Import a booking</button>
          )}
          </div>
          {guest && <p className="mt-1 text-sm text-stone-600">Build without an account. Your draft stays in this browser until you save it.</p>}
        </section>
      )}

      {/* Trip header */}
      {/* …and everything an advisor adds to a trip. Not before the dates
          exist: with no days there is nowhere for a hotel or a stop to go, and
          a toolbar of seven buttons above an empty planner was the complaint.
          The start card in TripSetupPanel is the whole page until then. */}
      {hasDates && (
      <section className="rounded-2xl border border-[var(--gold-light)] bg-[var(--surface)] p-4 shadow-[0_10px_30px_rgba(23,45,82,.06)] sm:p-6">
        {/* SET ONCE, THEN RE-READ ON EVERY VISIT FOR THE REST OF THE TRIP.
            The name, the dates, who is coming and what time a day starts are
            answered in the first minute of a trip and then sit open at the
            top of this page for months. Behind a disclosure they are one line
            until somebody wants them; the summary carries the trip's name and
            dates so the page still says which trip this is with it shut. */}
        <details id="trip-details" open={!hasDates || undefined} className="group -mx-1 scroll-mt-28 rounded-xl px-1">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 marker:content-none">
            <span className="text-sm font-semibold text-[var(--navy)]">
              {itin.title?.trim() || "This trip"}
              {itin.datesUnknown ? <span className="ml-2 font-normal text-stone-500">Dates unknown</span> : itin.startDate && <span className="ml-2 font-normal text-stone-500">{tripBarDates({ startDate: itin.startDate, endDate: itin.endDate })}</span>}
            </span>
            <span className="text-xs font-semibold text-[var(--gold-ink)]">Trip details <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-180">⌄</span></span>
          </summary>
          <div className="pt-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            <label className="block"><span className={caption}>Trip name</span><input className={inputClass} value={shownTitle} onChange={(e) => set({ title: e.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block"><span className={caption}>Start date</span><DateField ariaLabel="Trip start date" className={inputClass} value={itin.datesUnknown ? "" : itin.startDate} onChange={(startDate) => {
                // Moving the start past the end takes the end with it, rather
                // than leaving a trip that finishes before it begins.
                if (itin.datesUnknown) { set(applyKnownDates(itin, startDate, "")); return; }
                set({ startDate, endDate: correctedEnd(startDate, itin.endDate) });
              }} /></label>
              <label className="block"><span className={caption}>End date</span><DateField ariaLabel="Trip end date" className={inputClass} min={earliestEnd(itin.startDate)} value={itin.datesUnknown ? "" : itin.endDate} onChange={(endDate) => { if (itin.datesUnknown) return; set({ endDate: correctedEnd(itin.startDate, endDate) }); }} /></label>
              <label className="block"><span className={caption} title="What time you set off each morning. Arrival times are worked out from this.">Day starts</span><input type="time" className={inputClass} value={itin.dayStartTime ?? "08:00"} onChange={(e) => set({ dayStartTime: e.target.value })} /></label>
            </div>
          </div>
          {!guest && <div className="mt-4"><TripCoverEditor key={reloadKey} cover={itin.coverPhoto} signedIn={Boolean(viewer?.signedIn)} onSave={(coverPhoto) => set({ coverPhoto })} /></div>}
          {/* Somewhere to put the things a trip has that no field asks about:
              who has the key, which pharmacy was open late, the driver's brother's
              number, what to do differently next time.
  
              Itinerary.notes has existed in the type since the planner was built
              and was never shown anywhere — not here, not in the print, not in
              the shared view. It was a field nobody could reach.
  
              Deliberately not a place for passport numbers or anything else that
              should not be sitting in a saved trip, and the label says so rather
              than leaving somebody to guess. */}
          <label className="mt-5 block border-t border-[var(--gold-light)] pt-4">
            <span className={caption}>Your notes</span>
            <textarea
              rows={3}
              className={`${inputClass} min-h-24`}
              value={itin.notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
              placeholder="Anything you want to remember — who has the key, where you parked, what to bring next time…"
            />
            <span className="mt-1.5 block text-xs font-normal leading-5 text-stone-500">
              Printed and shared with the trip — keep passport numbers and anything private out.
            </span>
          </label>
  
          </div>
        </details>
        <div id="trip-bookings" className="mt-5 flex scroll-mt-28 flex-wrap items-center gap-2 border-t border-[var(--gold-light)] pt-4">
          <h2 className="w-full text-base font-bold text-[var(--navy)]">Add to your itinerary</h2>
          <button type="button" onClick={() => { setEditingFlightId(null); setTab(tab === "flight" ? null : "flight"); }} className={toolbarButton(nextSetup === "flights")}><Icon name="plane" className="mr-2 size-4"/>Add flight</button>
          <button type="button" onClick={() => { setEditingLodgingId(null); setTab(tab === "hotel" ? null : "hotel"); }} className={toolbarButton(nextSetup === "stay")}><Icon name="bed" className="mr-2 size-4"/>Add hotel</button>
          <button type="button" onClick={() => setTab(tab === "activity" ? null : "activity")} className={toolbarButton(nextSetup === "stops")}><Icon name="map-pin" className="mr-2 size-4"/>Add activity</button>
          {!guest && <button type="button" onClick={() => setTab(tab === "import" ? null : "import")} className={toolbarButton(false)}>Import booking</button>}
          {/* Only once there are stops to arrange: on an empty trip it used to
              answer "Route planned." with nothing to plan. */}
          {itin.activities.length > 0 && <button type="button" onClick={planMyRoute} disabled={planning} className={`ml-auto ${toolbarButton(unscheduled.length > 0)} disabled:opacity-60`}>{planning ? "Planning…" : "Plan my route"}</button>}
          {planNote && <span className="text-xs font-semibold text-[var(--navy)]">{planNote}</span>}
        </div>
        {/* Booked already? The quickest way to fill a trip is the confirmation
            itself (Smart Import), so say so where the trip is being built. */}
        {guest ? (
          <p className="mt-3 text-xs leading-5 text-stone-600">
            Booked?{" "}
            <Link href={`/login?next=${encodeURIComponent("/itinerary?import=1")}`} className="font-semibold text-[var(--navy)] underline underline-offset-4">Log in to add it from the confirmation</Link>
          </p>
        ) : itin.flights.length + itin.lodging.length === 0 && tab !== "import" ? (
          <p className="mt-3 text-xs leading-5 text-stone-600">
            Booked?{" "}
            <button type="button" onClick={() => setTab("import")} className="min-h-8 font-semibold text-[var(--navy)] underline underline-offset-4">Add it from the confirmation</button>
          </p>
        ) : null}

        <div ref={editFormRef}>
        {tab === "flight" && (() => {
          const editing = itin.flights.find((x) => x.id === editingFlightId);
          return (
            <FlightForm
              key={editing?.id ?? "new"}
              startDate={itin.startDate}
              initial={editing}
              units={units}
              onAdd={async (f) => {
                const saved = await (editing ? updateFlight(f) : addFlight(f));
                if (!saved) return false;
                setEditingFlightId(null);
                setTab(null);
              }}
              onRemove={editing ? () => { removeFlight(editing.id); setEditingFlightId(null); setTab(null); } : undefined}
              onCancel={() => { setEditingFlightId(null); setTab(null); }}
            />
          );
        })()}
        {tab === "hotel" && (
          <LodgingForm
            key={editingLodgingId ?? "new"}
            startDate={itin.startDate}
            initial={itin.lodging.find((l) => l.id === editingLodgingId)}
            units={units}
            onAdd={async (l) => { if (!await saveLodging(l)) return false; setTab(null); setEditingLodgingId(null); }}
            onRemove={editingLodgingId ? () => { removeLodging(editingLodgingId); setTab(null); setEditingLodgingId(null); } : undefined}
            onCancel={() => { setTab(null); setEditingLodgingId(null); }}
          />
        )}
        {tab === "activity" && <ActivityForm startDate={itin.startDate} units={units} onAdd={async (a) => { if (!await addActivity(a)) return false; setTab(null); }} itineraries={itineraries} />}
        {guest && tab === "import" && <section className="mt-4 rounded-xl border border-[var(--gold-light)] bg-white p-4" data-testid="guest-import">
          <h2 className="text-lg font-bold text-[var(--navy)]">Import a booking</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">Sign in to import a confirmation. Your current draft stays on this device.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`/login?next=${encodeURIComponent("/itinerary?import=1")}`} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--navy)] px-4 text-sm font-semibold text-white">Sign in to import</Link>
            <button type="button" onClick={() => setTab(null)} className="inline-flex min-h-11 items-center rounded-xl border border-[var(--gold-light)] px-4 text-sm font-semibold text-[var(--navy)]">Enter manually</button>
          </div>
        </section>}
        {!guest && tab === "import" && <SmartImportPanel tripTitle={itin.title} onImport={importSmartImportItems} onCancel={() => setTab(null)} />}
        </div>
      </section>
      )}

      {/* Analysis + day-by-day */}
      {loaded && days.length > 0 && (
        <>
          <div id="trip-schedule" className="flex scroll-mt-28 flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <Stat label="Nights" value={summary.nights} />
            <Stat label="Missing lodging" value={summary.nightsWithoutLodging} warn={summary.nightsWithoutLodging > 0} />
            <Stat label="Open days" value={summary.emptyDays} />
            <Stat label="Driving" value={`${summary.travelHours} h`} />
            {summary.overpackedDays > 0 && <Stat label="Over-packed days" value={summary.overpackedDays} warn />}
            <div className="ml-auto flex flex-wrap items-center gap-3">
              {/* Off until asked for. Somebody keeping the times wants them on
                  every day of the trip and on whichever phone they open it on,
                  so the answer is saved with the trip rather than the browser.
                  On Itineraries it is not offered at all until the account
                  turns the kosher & Shabbos layer on — a general travel agency
                  should not be shown a zmanim button, and one that plans kosher
                  trips flips one switch and has it. */}
              {showZmanimHere && (
                <button
                  type="button"
                  onClick={() => set({ showZmanim: !itin.showZmanim })}
                  aria-pressed={Boolean(itin.showZmanim)}
                  className={`inline-flex h-14 items-center rounded-full border px-5 text-xs font-bold shadow-[0_4px_14px_rgba(21,32,74,.08)] transition ${
                    itin.showZmanim
                      ? "border-[var(--navy)] bg-[var(--navy)] text-white hover:bg-[var(--gold)]"
                      : "border-[var(--gold-light)] bg-white text-stone-500 hover:text-[var(--navy)]"
                  }`}
                >
                  {itin.showZmanim ? "Zmanim on" : "Show zmanim"}
                </button>
              )}
              <span className="relative grid h-14 w-[14rem] grid-cols-2 overflow-hidden rounded-full border border-[var(--gold-light)] bg-white p-1.5 shadow-[0_4px_14px_rgba(21,32,74,.08)]">
                <span aria-hidden="true" className={`absolute bottom-1.5 left-1.5 top-1.5 w-[calc(50%-0.375rem)] rounded-full bg-[var(--navy)] shadow-sm transition-transform duration-300 ease-out ${view === "calendar" ? "translate-x-full" : "translate-x-0"}`} />
                <button type="button" onClick={() => setView("days")} aria-pressed={view === "days"} className={`relative z-10 flex min-h-0 items-center justify-center rounded-full px-4 text-xs font-bold transition-colors duration-300 ${view === "days" ? "text-white" : "text-stone-500 hover:text-[var(--navy)]"}`}>Day view</button>
                <button type="button" onClick={() => setView("calendar")} aria-pressed={view === "calendar"} className={`relative z-10 flex min-h-0 items-center justify-center rounded-full px-4 text-xs font-bold transition-colors duration-300 ${view === "calendar" ? "text-white" : "text-stone-500 hover:text-[var(--navy)]"}`}>Calendar</button>
              </span>
              {/* The navy fill is a <span>, not the <a>: a global rule
                  (app/globals.css) forces a 0.75rem radius onto any anchor with
                  a bg- class, which overrode rounded-full and made the inner a
                  rounded rectangle inside the pill track. Mirroring the toggle
                  above — an absolutely-inset span under a transparent link —
                  keeps the fill immune to that rule. */}
              <span className="group relative inline-flex h-14 items-center overflow-hidden rounded-full border border-[var(--gold-light)] bg-white p-1.5 shadow-[0_4px_14px_rgba(21,32,74,.08)]">
                <span aria-hidden="true" className="absolute inset-1.5 rounded-full bg-[var(--navy)] transition-colors group-hover:bg-[var(--gold)]" />
                <Link href="/itinerary/print" target="_blank" className="relative z-10 inline-flex h-full items-center justify-center px-5 text-xs font-bold text-white">Print / PDF</Link>
              </span>
              {/* SEE THE WHOLE THING AS THE TRAVELLER DOES, without leaving the
                  builder. Print/PDF beside it opens a tab and shows the paper
                  version; this shows the document itself, in place, and changes
                  nothing — no share token is minted, which is what the old
                  "Preview as client" on the proposal quietly did. */}
              <PreviewDialog label="Preview the whole itinerary" title={itin.title?.trim() || "This trip"}>
                <PrintableItinerary itin={itin} burials={burials} siteBrand={itineraries ? "itineraries" : "kosher"} embedded />
              </PreviewDialog>
            </div>
          </div>

          {unscheduled.length > 0 && (
            <details id="trip-unscheduled" open={unscheduledOpen} onToggle={(e) => setUnscheduledOpen(e.currentTarget.open)} className="group rounded-xl border border-dashed border-[var(--gold)] bg-[#FAF8F3]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 marker:content-none">
                <span className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)]">Not scheduled yet · Ideas ({unscheduled.length})</span>
                <span aria-hidden="true" className="text-lg text-[var(--gold-ink)] transition-transform group-open:rotate-180">⌄</span>
              </summary>
              <div className="border-t border-[var(--gold-light)] px-4 pb-4">
              <p className="mt-1 text-sm text-stone-600">Choose a day, or use <strong>Plan route</strong>.</p>
              <ul className="mt-3 space-y-2">
                {unscheduled.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gold-light)] pt-2 first:border-t-0 first:pt-0">
                    <span className="min-w-0">
                      <span className="font-semibold text-[var(--navy)]">{a.name}</span>
                      {!a.coordinates && <span className="ml-2 text-xs text-amber-800">no location yet</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <select value="" onChange={(e) => e.target.value && scheduleStop(a.id, e.target.value)} className="rounded-md border border-[var(--gold-light)] bg-white px-2 py-1 text-xs text-[var(--navy)]">
                        <option value="">Put on a day…</option>
                        {days.map((d) => <option key={d.date} value={d.date}>Day {d.index + 1} — {d.label}</option>)}
                      </select>
                      <button type="button" onClick={() => removeActivity(a.id)} className="text-xs text-stone-400 hover:text-red-700">✕</button>
                    </span>
                  </li>
                ))}
              </ul>
              </div>
            </details>
          )}

          {itineraries && <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <label htmlFor="planner-trip-search" className="block text-sm font-bold text-[var(--navy)]">Search this itinerary</label>
            <input id="planner-trip-search" type="search" value={tripQuery} onChange={e => setTripQuery(e.target.value)} placeholder="Find a flight, hotel, activity or address" className="min-h-12 w-full rounded-lg border border-slate-300 px-3 text-base" />
            {tripQuery.trim() && <div className="space-y-2" aria-live="polite">{(() => {
              const terms = tripQuery.trim().toLowerCase().split(/\s+/);
              const match = (parts: (string | undefined)[]) => terms.every(t => parts.join(" ").toLowerCase().includes(t));
              const matches = days.flatMap(day => [
                ...day.activities.map(a => ({ title: a.name, parts: [a.name,a.address], day })),
                ...(day.lodging ? [{ title: day.lodging.name, parts: [day.lodging.name,day.lodging.address], day }] : []),
                ...day.flightsDeparting.map(f => ({ title: [f.airline,f.flightNo,f.from,"to",f.to].filter(Boolean).join(" "), parts: [f.airline,f.flightNo,f.from,f.to], day }))
              ].filter(item => match([...item.parts,day.date,day.label])));
              const ideas = unscheduled.filter(a => match([a.name,a.address]));
              return matches.length || ideas.length ? <>{ideas.map(a => <button key={a.id} type="button" onClick={() => {setUnscheduledOpen(true);setTripQuery("");document.getElementById("trip-unscheduled")?.scrollIntoView({block:"start",behavior:"smooth"});}} className="block min-h-11 w-full rounded-lg bg-slate-50 p-3 text-left text-sm"><strong>{a.name}</strong><span className="block text-slate-600">Not scheduled yet · Assign a day</span></button>)}{matches.map((item,i) => <button type="button" key={i} onClick={() => {setView("days"); setTripQuery(""); requestAnimationFrame(() => requestAnimationFrame(() => {const element = document.getElementById("trip-day-" + item.day.date); if(element instanceof HTMLDetailsElement) element.open = true; element?.scrollIntoView({block:"start",behavior:"smooth"});}));}} className="block min-h-11 w-full rounded-lg bg-slate-50 p-3 text-left text-sm"><strong>{item.title}</strong><span className="block text-slate-600">Day {item.day.index + 1} · {item.day.label}</span></button>)}</> : <p className="text-sm text-slate-600">No matching events or ideas.</p>;
            })()}</div>}
            <button type="button" aria-pressed={mapVisible} onClick={() => setMapVisible(v=>!v)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold">{mapVisible ? "Schedule only" : "Schedule + map"}</button>
          </section>}
          <div className={itineraries && mapVisible ? "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)]" : ""}>
          <div className="min-w-0 space-y-4">
          {itineraries && view === "days" && days.length > 1 && (
            <nav aria-label="Jump to a trip day" className="flex gap-2 overflow-x-auto pb-2">
              {days.map((day) => (
                <a key={day.date} href={`#trip-day-${day.date}`} onClick={() => {
                  const element = document.getElementById(`trip-day-${day.date}`);
                  if (element instanceof HTMLDetailsElement) element.open = true;
                }} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-[var(--gold-light)] bg-white px-3 text-sm font-semibold text-[var(--navy)]">
                  Day {day.index + 1}
                </a>
              ))}
            </nav>
          )}
          {view === "calendar" ? (
            <CalendarView days={days} />
          ) : (
            <div className="space-y-4">
              {itin.datesUnknown && <button type="button" onClick={() => set(addUnknownDay(itin))} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold">Add day</button>}
              {days.map((day) => (
                <DayCard
                  key={day.date}
                  day={day}
                  units={units}
                  signedIn={Boolean(viewer?.signedIn)}
                  walletTravelers={itineraries ? travelersOf(itin) : undefined}
                  isToday={day.date === todayInTrip}
                  adjustments={itin.adjustments ?? []}
                  zmanim={zmanimForToday?.[day.date]}
                  onRecordAdjustment={recordAdjustment}
                  onClearAdjustments={clearAdjustments}
                  // Day one opens by default, except while the trip is running
                  // — then the day they are on does, and day one is history.
                  defaultOpen={todayInTrip ? day.date === todayInTrip : day.index === 0}
                  burials={burials}
                  itineraries={itineraries}
                  onMove={moveStopBy}
                  onUpdate={updateActivity}
                  onSetAttachments={setActivityAttachments}
                  onRemove={removeActivity}
                  onAddStop={addActivity}
                  onSaveLodging={saveLodging}
                  onRemoveLodging={removeLodging}
                  onAddFlight={addFlight}
                  onUpdateFlight={updateFlight}
                  onRemoveFlight={removeFlight}
                  allDates={days.map((d) => ({ date: d.date, label: d.label }))}
                  meetingPoint={itin.meetingPoints?.[day.date] ?? ""}
                  onMeetingPoint={(value) => {
                    const next = { ...(itin.meetingPoints ?? {}) };
                    if (value) next[day.date] = value; else delete next[day.date];
                    set({ meetingPoints: next });
                  }}
                  askDay={`Day ${day.index + 1}, ${day.label}${itin.title ? ` of ${itin.title}` : ""}`}
                />
              ))}
            </div>
          )}
          </div>
          {itineraries && mapVisible && <div className="order-first min-w-0 xl:order-last xl:sticky xl:top-24 xl:max-h-[calc(100dvh-7rem)] xl:overflow-y-auto"><TripPlacesMap itinerary={itin} days={days} initiallyOpen /></div>}
          </div>
        </>
      )}


      {hasDates && (
      <div className="grid gap-3 md:grid-cols-2">
        <details id="trip-travelers" className="group scroll-mt-28 rounded-xl border border-[var(--gold-light)] bg-[#FAF8F3]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 marker:content-none">
            <span className="text-sm font-semibold text-[var(--navy)]">Travelers <span className="font-normal text-stone-400">({travelersOf(itin).length})</span></span>
            <span aria-hidden="true" className="text-lg text-[var(--gold-ink)] transition-transform group-open:rotate-180">⌄</span>
          </summary>
          <div className="border-t border-[var(--gold-light)] p-3">
            {itineraries && tripId && !guest && <div className="mb-4 space-y-2 text-sm text-stone-600">
              <p>Enter a different email for each traveler and send an individual invitation. New travelers choose their own password. They stay the same person in the chat on every device. The first invite publishes your itinerary. Use Publish changes after editing. Everyone invited can chat together. Each traveler can open their own assigned documents.</p>
              <TripCompanionCode tripId={tripId} openDirectly openChat />
              <button type="button" disabled={saveState === "saving" || saveState === "error" || draftStatus === "Publishing…"} onClick={() => void publishChanges()} className={toolbarButton(false)}>Publish changes to travelers</button>
              {itineraries && tripId && !guest && <TripSharingPanel tripId={tripId} travelers={travelersOf(itin)} />}
            </div>}
            <TravelersPanel
              travelers={participantsOf(itin)}
              onChange={(travelers) => {const ids=new Set(travelers.filter(t=>t.traveling!==false).map(t=>t.id));set({travelers,travelerName:travelers.find(t=>t.traveling!==false)?.name??"",rooms:itin.rooms?.map(room=>({...room,travelerIds:room.travelerIds.filter(id=>ids.has(id))}))})}}
              bookingFor={itin.bookingFor}
              onBookingFor={(bookingFor, traveler) => {
                const travelers = traveler ? [...participantsOf(itin), traveler] : participantsOf(itin);
                set({ bookingFor, travelers, travelerName: travelers[0]?.name ?? "" });
              }}
              tripId={tripId}
              privateInvites={itineraries}
              tripSaving={saveState === "saving" || saveState === "error"}
            />
            {itineraries && tripId && !guest && <TravelerDetailsPanel key={tripId} tripId={tripId} people={participantsOf(itin)} onProgress={setDetailsSummary} disabled={saveState==="saving"||saveState==="error"}/>}
          </div>
        </details>
        {!guest && <details className="group rounded-xl border border-[var(--gold-light)] bg-[#FAF8F3]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 marker:content-none">
            <span className="text-sm font-semibold text-[var(--navy)]">Share this itinerary</span>
            <span aria-hidden="true" className="text-lg text-[var(--gold-ink)] transition-transform group-open:rotate-180">⌄</span>
          </summary>
          <div className="border-t border-[var(--gold-light)] space-y-3 p-3">
            <ShareItineraryPanel />
            {/* Renders nothing at all unless this is a Business account. */}
            {!itineraries && <SendToClientPanel />}
          </div>
        </details>}
        <details className="group rounded-xl border border-[var(--gold-light)] bg-[#FAF8F3]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 marker:content-none">
            <span className="text-sm font-semibold text-[var(--navy)]">Rooms for this trip</span>
            <span aria-hidden="true" className="text-lg text-[var(--gold-ink)] transition-transform group-open:rotate-180">⌄</span>
          </summary>
          <div className="border-t border-[var(--gold-light)] p-3"><RoomGroupsPanel itin={itin} onChange={persist} /></div>
        </details>
      </div>
      )}

      {hasDates && <BookFlightsPanel itin={itin} />}

      {/* THE SAME THINGS AGAIN, AS LISTS. Every flight, hotel and stop below is
          already on its own day above — this is the second view of it, useful
          for "show me every flight" and for deleting one, and not worth a
          permanent section of the page. Shut by default, under the trip. */}
      {(itin.flights.length + itin.lodging.length + itin.activities.length) > 0 && (
        <details className="group rounded-xl border border-[var(--gold-light)] bg-[#FAF8F3] px-4">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 marker:content-none">
          <span className="text-sm font-semibold text-[var(--navy)]">Everything on this trip, as lists</span>
          <span aria-hidden="true" className="text-lg text-[var(--gold-ink)] transition-transform group-open:rotate-180">⌄</span>
        </summary>
        <div className="grid gap-3 border-t border-[var(--gold-light)] py-4 md:grid-cols-3">
          <BookingList
            title="Flights"
            items={itin.flights.map((f) => {
              // A red-eye reads as leaving and landing on the same day unless
              // the list says otherwise, which is how a night in the air went
              // missing from the plan.
              const night = readOvernightFlight(f);
              const lands = night.arrivalDate > f.date ? ` → lands ${night.arrivalDate}` : "";
              return {
                id: f.id,
                label: `${f.from} → ${f.to}`,
                sub: `${f.date}${f.departTime ? " · " + f.departTime : ""}${lands}${night.overnight ? " · overnight" : ""}`,
              };
            })}
            onRemove={removeFlight}
            onEdit={(id) => { setEditingFlightId(id); setTab("flight"); }}
          />
          <BookingList title="Lodging" items={itin.lodging.map((l) => ({ id: l.id, label: l.type === "overnight-transit" ? `Overnight ${l.name || "transit"}` : l.name, sub: `${l.checkIn} → ${l.checkOut}` }))} onRemove={removeLodging} onEdit={(id) => { setEditingLodgingId(id); setTab("hotel"); }} />
          <section id="trip-documents" className="mt-5 scroll-mt-28 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-base font-bold text-[var(--navy)]">Documents</h2>
          {tripDocuments(itin).length === 0 ? <p className="mt-2 text-sm text-slate-600">No documents yet.</p> : <ul className="mt-2 space-y-1">{tripDocuments(itin).map((doc) => <li key={doc.attachment.id} className="text-sm">{doc.attachment.name || "Document"}</li>)}</ul>}
        </section>
        <BookingList title="Activities" items={itin.activities.map((a) => ({ id: a.id, label: a.name, sub: `${a.date}${a.startTime ? " · " + a.startTime : ""}` }))} onRemove={removeActivity} />
        </div>
        </details>
      )}


      {!guest && tripId && <ShareTripWithSupport key={tripId} tripId={tripId} />}
    </div></div>
    </GuestContext.Provider>
  );
}

// ---- Day card with checks + suggestions ------------------------------

function CalendarView({ days }: { days: ReturnType<typeof buildDays> }) {
  const firstDate = days[0]?.date ? new Date(`${days[0].date}T12:00:00Z`) : null;
  const weekStart = weekStartFor(pageWeekLang());
  const leading = firstDate ? leadingBlanks(firstDate.getUTCDay(), weekStart) : 0;
  const weekdays = rotateWeek(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], weekStart);

  return (
    <section className="rounded-2xl border border-[var(--gold-light)] bg-[#FAF8F3] p-3 sm:p-4">
      <div className="hidden grid-cols-7 gap-2 border-b border-[var(--gold-light)] pb-2 sm:grid">
        {weekdays.map((weekday) => <p key={weekday} className="text-center text-[10px] font-bold uppercase tracking-[0.12em] text-stone-400">{weekday}</p>)}
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-7">
        {Array.from({ length: leading }).map((_, index) => <span key={`blank-${index}`} className="hidden min-h-28 sm:block" />)}
        {days.map((day) => {
          const date = new Date(`${day.date}T12:00:00Z`);
          return (
            <article key={day.date} className="min-h-28 rounded-xl border border-[var(--gold-light)] bg-white p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-bold text-[var(--navy)] sm:text-sm">{date.getUTCDate()}</p>
                <p className="text-[10px] text-stone-400 sm:hidden">{weekdays[date.getUTCDay()]}</p>
              </div>
              <div className="mt-2 space-y-1.5">
                {day.flightsArriving.length + day.flightsDeparting.length > 0 && <p className="truncate text-[10px] font-semibold text-[var(--gold-ink)]">✈ Flight</p>}
                {day.activities.slice(0, 3).map((activity) => (
                  <p key={activity.id} className="truncate text-xs font-semibold text-[var(--navy)]" lang={activity.yiddishName ? "yi" : undefined} dir={activity.yiddishName ? "rtl" : undefined}>
                    {activity.yiddishName || activity.name}
                  </p>
                ))}
                {day.activities.length > 3 && <p className="text-[10px] text-stone-400">+{day.activities.length - 3} more</p>}
                {day.lodging && <p className="truncate text-[10px] text-stone-500">🛏 {day.lodging.name}</p>}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

/** "14:05" → 845. Anything else → null; nothing is guessed from a blank. */
function clockMins(t?: string): number | null {
  const m = t && /^(\d{1,2}):(\d{2})$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// A flight with no time keeps the place it has always had: an arrival opens the
// day, a departure closes it. These sit outside the 0–1439 clock so they cannot
// collide with a real time.
const OPENS_THE_DAY = -1;
const CLOSES_THE_DAY = 100000;

function DayCard({ day, isToday, defaultOpen, adjustments, zmanim, onRecordAdjustment, onClearAdjustments, burials, itineraries = false, signedIn, walletTravelers, onMove, onUpdate, onSetAttachments, onRemove, onAddStop, onSaveLodging, onRemoveLodging, onAddFlight, onUpdateFlight, onRemoveFlight, allDates, units, meetingPoint = "", onMeetingPoint, askDay }: {
  day: ReturnType<typeof buildDays>[number];
  /** Today, on the traveler's own device. Marked, and opened. */
  isToday?: boolean;
  /** What actually happened, against the plan. Only asked about on the day. */
  adjustments: ItinAdjustment[];
  /** The day's halachic times, when the traveler has asked to see them. */
  zmanim?: ZmanimDay;
  onRecordAdjustment: (adjustment: ItinAdjustment) => void;
  onClearAdjustments: (dayKey: string) => void;
  defaultOpen?: boolean;
  /** Boarding passes need an account; without one there is nowhere to put them. */
  signedIn: boolean;
  walletTravelers?: ItinTraveler[];
  burials: Record<string, string[]>;
  /** True on the White Glove Itineraries brand — no kosher tools here. */
  itineraries?: boolean;
  onMove: (id: string, direction: -1 | 1) => void;
  onUpdate: (a: ItinActivity) => Promise<boolean | void> | void;
  /**
   * Only the attachments, by id.
   *
   * Not `onUpdate` with the whole row: what the day card holds is a
   * DayActivity, which carries worked-out arrival times and distances, and
   * writing one back would store the arithmetic as if the traveler had typed
   * it.
   */
  onSetAttachments: (id: string, attachments: ItinAttachment[]) => void | Promise<boolean>;
  onRemove: (id: string) => void;
  /** Add straight onto this day, so a gap is filled where it is noticed. */
  onAddStop: (a: ItinActivity) => Promise<boolean | void> | void;
  onSaveLodging: (l: ItinLodging) => Promise<boolean | void> | void;
  onRemoveLodging: (id: string) => void;
  onAddFlight: (f: ItinFlight) => Promise<boolean | void> | void;
  onUpdateFlight: (f: ItinFlight) => Promise<boolean | void> | void;
  onRemoveFlight: (id: string) => void;
  allDates: Array<{ date: string; label: string }>;
  /** Every distinct unit on the trip — see ItineraryBuilder's own comment. */
  units: Array<{ unitKey: string; label: string }>;
  meetingPoint?: string;
  onMeetingPoint?: (value: string) => void;
  askDay?: string;
}) {
  const guest = useContext(GuestContext);
  const [adding, setAdding] = useState<"stop" | "hotel" | "flight" | null>(null);
  const [editingFlight, setEditingFlight] = useState<string | null>(null);
  const [editingLodging, setEditingLodging] = useState(false);
  const [nearby, setNearby] = useState<Array<{ name: string; href: string; km: number }> | null>(null);
  const [ai, setAi] = useState<{ text?: string; reason?: string; suggestions?: Array<{ name: string; note?: string }> } | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(defaultOpen ?? day.index === 0);

  const anchor = day.activities.find((a) => a.coordinates) || (day.lodging?.coordinates ? { coordinates: day.lodging.coordinates } : null);
  const canSuggest = Boolean(anchor?.coordinates);
  const hasFreeTime = (day.freeHours ?? 0) >= 3;

  /**
   * A day spent entirely in the air has no free time to fill.
   *
   * Not "there is a flight today" — a morning landing leaves the whole day.
   * It is a day with flights and nothing else possible on the ground: no
   * stops, nowhere to sleep but the plane, or a flight that takes off and
   * lands on different days. Offering to fill that day is offering something
   * nobody can use.
   */
  const flyingAllDay =
    (day.flightsDeparting.length > 0 || day.flightsArriving.length > 0) &&
    day.activities.length === 0 &&
    (Boolean(day.overnightFlight) ||
      day.flightsDeparting.some((f) => flightArrivalDate(f) !== f.date) ||
      day.flightsArriving.some((f) => flightArrivalDate(f) !== f.date));

  async function showNearby() {
    if (!anchor?.coordinates) return;
    const exclude = day.activities.map((a) => a.name).join("|");
    try {
      const res = await fetch(`/api/itinerary/nearby?coordinates=${encodeURIComponent(anchor.coordinates)}&exclude=${encodeURIComponent(exclude)}`);
      const data = await res.json().catch(() => ({ suggestions: [] }));
      setNearby(data.suggestions ?? []);
    } catch {
      // A network-level failure rejects before res is assigned; without this the
      // button appeared to do nothing and left an unhandled rejection.
      setNearby([]);
    }
  }
  async function askAi() {
    setLoadingAi(true);
    const location = day.activities[0]?.address || day.activities[0]?.name || day.lodging?.address || day.lodging?.name || "";
    try {
      const res = await fetch("/api/itinerary/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location, date: day.label, freeHours: day.freeHours, alreadyPlanned: day.activities.map((a) => a.name) }),
      });
      const data = await res.json().catch(() => ({ available: false, reason: "Failed." }));
      setAi(data.available ? { text: data.text, suggestions: data.suggestions } : { reason: data.reason });
    } catch {
      setAi({ reason: "Could not get ideas just now. Check your connection and try again." });
    } finally {
      // Always clear the spinner — a rejected fetch used to leave the button
      // stuck reading "Getting ideas…" for ever.
      setLoadingAi(false);
    }
  }

  // The day is drawn in clock order.
  //
  // It used to be drawn in a fixed sequence — every arrival, then the stops,
  // then every departure — whatever the times said. So a flight leaving at
  // 07:00 was printed at the bottom of the day, under stops that happen hours
  // after the traveler is already in the air, and a landing at 22:00 was
  // printed at the top. This builds one ordered list instead, which is what
  // the printed itinerary has always done.
  //
  // Two rules keep it honest. Nothing is given a time it does not have: an
  // untimed flight falls back to the end of the day it was already at. And the
  // stops never reorder among themselves — their order is the driving order,
  // which the ↑↓ buttons own — so a stop that runs past midnight cannot wrap
  // its clock back to 00:30 and jump to the top of the day.
  const timeline: Array<{ at: number; node: React.ReactNode }> = [];
  const place = (at: number, node: React.ReactNode) => timeline.push({ at, node });

  // One journey may have been entered as two flights — JFK → AMS and then
  // AMS → KRK. The line drawn is the journey; the form opened is whichever LEG
  // was pressed, because the legs are what the traveler actually saved and
  // editing the journey would write one flight over both.
  const flightBlock = (f: ItinJourney, direction: "arrive" | "depart") => {
    const openLeg = f.legs.find((l) => l.id === editingFlight);
    const toggleLeg = (id: string) => setEditingFlight(editingFlight === id ? null : id);
    return (
      <div key={`${direction}-${f.id}`}>
        <FlightLine
          flight={f}
          direction={direction}
          landsSameDay={direction === "depart" && day.flightsArriving.some((a) => a.id === f.id)}
          onEdit={() => toggleLeg(f.legs[0].id)}
          onEditLeg={toggleLeg}
        />
        {openLeg && (
          <FlightForm
            key={openLeg.id}
            startDate={day.date}
            initial={openLeg}
            units={units}
            onAdd={async (next) => { if (await onUpdateFlight(next) === false) return false; setEditingFlight(null); }}
            onRemove={() => { onRemoveFlight(openLeg.id); setEditingFlight(null); }}
            onCancel={() => setEditingFlight(null)}
          />
        )}
        {/* The pass goes on the LEG, not the journey. A connection entered as
            two flights has two passes, and the journey is a reading of them
            rather than a thing that exists to hang a file on. */}
        {f.legs.map((legFlight) => (
          <StopAttachments
            key={legFlight.id}
            attachments={legFlight.attachments}
            signedIn={signedIn}
            travelers={walletTravelers}
            onChange={(attachments) => onUpdateFlight({ ...legFlight, attachments })}
          />
        ))}
      </div>
    );
  };

  for (const f of day.flightsArriving) {
    // A flight that takes off and lands on the same day is one flight, not
    // two. It belongs to both of the day's lists, and while departures were
    // drawn at the bottom and arrivals at the top nobody noticed the same
    // flight was on the page twice. In clock order the two land next to each
    // other, so it is drawn once — on its departure, which carries the
    // landing time — and skipped here.
    if (day.flightsDeparting.some((d) => d.id === f.id)) continue;
    place(clockMins(f.arriveTime) ?? OPENS_THE_DAY, flightBlock(f, "arrive"));
  }

  // The drive that opens the day happens at the moment the day starts, and the
  // one that closes it at the moment the day ends — so the drive to the
  // airport lands next to the flight it is for.
  let cursor = clockMins(day.startTime) ?? 8 * 60;
  const openingLeg = day.travelLegs.find((l) => l.kind === "arrive-airport" || l.kind === "from-lodging");
  if (openingLeg) place(cursor, <TransferLine key="opening-leg" leg={openingLeg} />);

  day.activities.forEach((a, i) => {
    cursor = Math.max(cursor, clockMins(a.arrivalTime ?? a.startTime) ?? cursor);
    const borderOnThisLeg = day.travelLegs.find(
      (leg) => leg.kind === "stop" && leg.toCoordinates === a.coordinates && leg.borderMinutes,
    );
    place(cursor, (
      <div key={a.id} className="rounded-xl border border-[var(--gold-light)] bg-white p-3.5 sm:p-4">
        {a.distanceFromPrev !== null && (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-5 text-stone-500">
            <span aria-hidden="true">↓</span>
            <span>{formatKm(a.distanceFromPrev)}</span>
            <span>·</span>
            <span>{a.travelIsMeasured ? "" : "≈"}{formatDuration(a.travelMinutesFromPrev)} from previous stop</span>
            <TimeSource source={a.travelSource} />
            {/* Which crossing, and whether the figure is something somebody
                checked or an allowance nobody has. The traveler can act on
                the difference; a lump sum hides it. */}
            {borderOnThisLeg?.borderSays ? (
              <span className="basis-full text-amber-800">including {borderOnThisLeg.borderSays}</span>
            ) : null}{" "}
            <a
              href={directionsBetweenUrl({ address: day.activities[i - 1]?.address, coordinates: day.activities[i - 1]?.coordinates }, { address: a.address, coordinates: a.coordinates })}
              target="_blank"
              rel="noreferrer"
              className="normal-case tracking-normal text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-2"
            >
              exact time →
            </a>
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <p className="min-w-0 font-[family-name:var(--font-display)] text-lg leading-snug text-[var(--navy)] sm:text-xl">
            <span className="mr-2 text-sm font-bold text-[var(--gold-ink)]">{i + 1}.</span>
            {a.startTime ? (
              <span className="mr-2 text-sm font-semibold text-[var(--gold-ink)]">{a.startTime}</span>
            ) : a.arrivalTime ? (
              <span className="mr-2 text-sm font-semibold text-[var(--gold-ink)]" title="Estimated arrival">{a.arrivalTime} <span className="font-normal">est.</span></span>
            ) : null}
            {a.startTime && a.arrivalTime && a.arrivalTime !== a.startTime ? (
              <span className={`mr-2 text-xs font-semibold ${a.arrivesLate ? "text-red-700" : "text-stone-500"}`}>
                Estimated arrival {a.arrivalTime}{a.arrivesLate ? ` — later than the ${a.startTime} start` : ""}
              </span>
            ) : null}
            <span lang={a.yiddishName ? "yi" : undefined} dir={a.yiddishName ? "rtl" : undefined}>{a.yiddishName || a.name}</span>
            {a.yiddishName ? <span className="ml-2 font-sans text-xs font-medium text-stone-500" lang="en" dir="ltr">{a.name}</span> : null}
          </p>
          <span className="flex flex-wrap items-center gap-1 sm:justify-end">
            {day.activities.length > 1 && (
              <>
                <button type="button" onClick={() => onMove(a.id, -1)} disabled={i === 0} aria-label={`Move ${a.name} earlier`} className="border border-[var(--gold-light)] px-2 py-0.5 text-xs text-[var(--navy)] transition hover:bg-[var(--cream-deep)] disabled:opacity-30">↑</button>
                <button type="button" onClick={() => onMove(a.id, 1)} disabled={i === day.activities.length - 1} aria-label={`Move ${a.name} later`} className="border border-[var(--gold-light)] px-2 py-0.5 text-xs text-[var(--navy)] transition hover:bg-[var(--cream-deep)] disabled:opacity-30">↓</button>
              </>
            )}
            <button type="button" onClick={() => setEditingId(editingId === a.id ? null : a.id)} className="border border-[var(--gold)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white">
              {editingId === a.id ? "Close" : "Edit"}
            </button>
          </span>
        </div>
        {editingId === a.id && (
          <EditStopForm
            activity={a}
            allDates={allDates}
            onSave={async (updated) => { if (await onUpdate(updated) === false) return false; setEditingId(null); }}
            onRemove={() => { onRemove(a.id); setEditingId(null); }}
            onCancel={() => setEditingId(null)}
          />
        )}
        {a.address && <p className="mt-2 break-words text-sm leading-6 text-stone-600">{a.address}</p>}
        {/* The ticket for this stop, kept on the stop. Only the traveler can
            open it; it is stripped from anything shared or printed. */}
        <StopAttachments
          attachments={a.attachments}
          allowPhotos
          signedIn={signedIn}
          travelers={walletTravelers}
          onChange={(attachments) => onSetAttachments(a.id, attachments)}
        />
        {/* No location means no driving time and an overstated free day.
            Say it on the stop, with the way to fix it right there. */}
        {!a.coordinates && editingId !== a.id && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-amber-800">
            <span>No address yet, so the driving to it is not counted.</span>
            <button
              type="button"
              onClick={() => setEditingId(a.id)}
              className="border border-[var(--gold)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white"
            >
              Add the address
            </button>
          </p>
        )}
        {/* Who you are going to daven by. The reason for the stop belongs
            on the stop, not one click away on the cemetery page. */}
        {!itineraries && a.keverSlug && (burials[a.keverSlug]?.length ?? 0) > 0 && (
          <details className="mt-3 rounded-lg bg-[var(--cream)] px-3 py-2 text-sm text-stone-700">
            <summary className="cursor-pointer font-semibold text-[var(--gold-ink)]">Who is buried here ({burials[a.keverSlug].length})</summary>
            <p className="mt-1 break-words leading-6">{burials[a.keverSlug].join(" · ")}</p>
          </details>
        )}
        {(a.phone || a.href || a.address || a.coordinates) && (
          <p className="mt-3 flex flex-wrap gap-2 text-sm">
            {/* Every stop gets its own navigate link, including the first
                one of the day. Leaving the destination alone lets Google
                Maps route from wherever the traveler actually is, which is
                the only sensible origin for the first stop — there is no
                previous stop to start from. */}
            {(a.address || a.coordinates) && (
              <a href={placeDirectionsUrl(a.address, a.coordinates)} target="_blank" rel="noreferrer" className="rounded-md border border-[var(--gold-light)] px-3 py-1.5 font-semibold text-[var(--navy)]">Navigate →</a>
            )}
            {a.phone && <a href={`tel:${a.phone.replace(/[^\d+]/g, "")}`} className="rounded-md border border-[var(--gold-light)] px-3 py-1.5 font-semibold text-[var(--navy)]">Call {a.phone}</a>}
            {/* An internal (/-prefixed) href on a stop only ever came from the
                kosher "Nearby" feature (a /cemeteries/[slug] link), which
                307-redirects to the kosher domain — so on itineraries a stale or
                imported one is suppressed rather than rendered as a Details link
                that would break the app. External booking links are unaffected. */}
            {a.href && (a.href.startsWith("/") ? (!itineraries && <Link href={a.href} className="rounded-md border border-[var(--gold-light)] px-3 py-1.5 font-semibold text-[var(--navy)]">Details →</Link>) : <a href={a.href} target="_blank" rel="noreferrer" className="rounded-md border border-[var(--gold-light)] px-3 py-1.5 font-semibold text-[var(--navy)]">Open link →</a>)}
          </p>
        )}
        {a.notes && <p className="mt-3 break-words text-sm leading-6 text-stone-500">{a.notes}</p>}
      </div>
    ));
  });

  const closingLeg = day.travelLegs.find((l) => l.kind === "to-lodging" || l.kind === "depart-airport");
  if (closingLeg) place(Math.max(cursor, clockMins(day.endTime) ?? cursor), <TransferLine key="closing-leg" leg={closingLeg} />);

  for (const f of day.flightsDeparting) {
    place(clockMins(f.departTime) ?? CLOSES_THE_DAY, flightBlock(f, "depart"));
  }

  // Same time means the order they were added in — the drive to a stop before
  // the stop, the landing before the day that starts with it.
  const ordered = timeline
    .map((entry, i) => ({ entry, i }))
    .sort((a, b) => a.entry.at - b.entry.at || a.i - b.i)
    .map((x) => x.entry.node);

  return (
    <details
      id={`trip-day-${day.date}`}
      className={`group scroll-mt-24 overflow-hidden rounded-2xl border shadow-[0_8px_24px_rgba(23,45,82,.045)] ${
        isToday ? "border-[var(--gold)] bg-[#FAF8F3] ring-1 ring-[var(--gold-light)]" : "border-[var(--gold-light)] bg-[#FAF8F3]"
      }`}
      open={expanded}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none flex-col gap-2 px-4 py-4 marker:content-none sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="font-[family-name:var(--font-display)] text-xl text-[var(--navy)]">Day {day.index + 1}</span>
          {isToday && (
            <span className="rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
              Today
            </span>
          )}
          <span className="truncate text-sm font-semibold text-stone-500">{day.label}</span>
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
          <span>{day.activities.length} {day.activities.length === 1 ? "stop" : "stops"}</span>
          {day.startTime && day.activities.length > 0 ? (
            <span>
              {day.startsFrom ? `From ${day.startsFrom}, ` : ""}{day.startTime}
              {day.endTime ? ` → ${day.endTime}` : ""}
            </span>
          ) : null}
          {day.travelHours > 0 ? (
            <span className="text-stone-400">
              {day.travelLegs.every((l) => l.measured) ? "" : "≈"}
              {day.travelHours} h driving
              {day.travelLegs.every((l) => l.source === "google") ? " (Google Maps)" : ""}
              {/* Said apart from the driving, and inside the total. "Seven
                  hours" says leave early; "five driving, two at the border"
                  says leave early AND that six in the morning may save one. */}
              {borderIsWorthSaying(day.borderMinutes) ? (
                <span className="text-amber-800"> · {formatWait(day.borderMinutes)} of it at the border</span>
              ) : null}
            </span>
          ) : null}
          {day.warnings.length > 0 && <span className="font-semibold text-amber-800">{day.warnings.length} {day.warnings.length === 1 ? "notice" : "notices"}</span>}
          <span aria-hidden="true" className="ml-1 text-lg leading-none text-[var(--gold-ink)] transition-transform group-open:rotate-180">⌄</span>
        </span>
      </summary>

      <div className="border-t border-[var(--gold-light)] px-4 pb-5 sm:px-5">
        {onMeetingPoint && <DayMeetingPoint value={meetingPoint ?? ""} onSave={onMeetingPoint} />}
        {askDay && <p className="mt-2 text-sm"><a className="font-semibold underline" href={"/assistant?context=" + encodeURIComponent("About " + askDay + ". Use only this day. Do not include private documents or messages.")}>Ask AI about this day</a></p>}
        {/* Only on the day itself. A trip three weeks away has nothing to say
            about how it is going, and a row of "are you running late?" buttons
            on every day of a fortnight would be noise on thirteen of them. */}
        {/* Above the day's own notices, because the times govern the day rather
            than comment on it — a Friday's candle-lighting decides when the
            driving has to stop. */}
        <DayZmanim zmanim={zmanim} />

        {isToday && (
          <DayProgress
            dayKey={day.date}
            adjustments={adjustments}
            stopsLeft={day.activities.length}
            typicalStopMins={90}
            onRecord={onRecordAdjustment}
            onClear={() => onClearAdjustments(day.date)}
          />
        )}

        {/* A warning that can be acted on carries the button to act on it, on
            the day it is about. Being told on day 4 that day 4 has nowhere to
            sleep, and then having to scroll back to the top of the page and
            pick the date again, is how a gap stays a gap. */}
        {day.warnings.map((w, i) => {
          const needsBed = w.startsWith("No place");
          const needsStops = w.startsWith("Nothing planned");
          return (
            <div key={i} className={`mt-3 rounded-r-md border-l-4 px-3 py-2 text-sm ${needsBed ? "border-red-400 bg-red-50 text-red-800" : "border-[var(--gold)] bg-[var(--cream)] text-stone-700"}`}>
              <p>{w}</p>
              {(needsBed || needsStops) && (
                <button
                  type="button"
                  onClick={() => setAdding(needsBed ? "hotel" : "stop")}
                  className="mt-2 rounded-full border border-[var(--navy)] bg-[var(--navy)] px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-white transition hover:border-[var(--gold)] hover:bg-[var(--gold)]"
                >
                  {needsBed ? "Add where you sleep" : "Add a stop to this day"}
                </button>
              )}
            </div>
          );
        })}

      <div className="mt-4 space-y-4">{ordered}</div>

      <p className="mt-5 rounded-lg bg-[var(--cream)] px-3 py-2.5 text-sm">
        {day.lodging && day.lodging.type !== "overnight-transit" ? null : <><span className={caption}>Tonight</span>{" "}</>}
        {day.lodging ? (
          <span className="text-[var(--navy)]">🛏️ {day.lodging.type === "overnight-transit" ? `Overnight ${day.lodging.name || "bus/flight"}` : staySchedule(day.lodging).stayingTonight}{day.lodging.address ? ` — ${day.lodging.address}` : ""}{day.lodging.phone ? <> · <a href={`tel:${day.lodging.phone.replace(/[^\d+]/g, "")}`} className="underline decoration-[var(--gold)] underline-offset-2">📞 {day.lodging.phone}</a></> : null}
            {day.lodging.confirmation ? <span className="ml-2 text-xs font-semibold text-stone-500">ref {day.lodging.confirmation}</span> : null}<span className="ml-2 text-xs font-semibold text-stone-500">{staySchedule(day.lodging).checkInLabel}</span>
            {/* Changed here, on the night it is about. The hotel was the one
                thing on a day that could only be edited from the top of the
                page, which meant scrolling away from the day to fix it. */}
            <button
              type="button"
              onClick={() => setEditingLodging((v) => !v)}
              className="ml-2 border border-[var(--gold)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white"
            >
              {editingLodging ? "Close" : "Edit"}
            </button>
          </span>
        ) : day.overnightFlight ? (
          <span className="text-[var(--navy)]">
            ✈️ On the flight — {flightRouteLabel(day.overnightFlight)}
            {day.overnightFlight.airline ? ` (${day.overnightFlight.airline}${day.overnightFlight.flightNo ? ` ${day.overnightFlight.flightNo}` : ""})` : ""}
            {day.overnightFlight.departTime ? `, departing ${day.overnightFlight.departTime}` : ""}
            <span className="ml-2 text-xs text-stone-500">no hotel needed tonight</span>
          </span>
        ) : (
          <span className="text-stone-400">— not set —</span>
        )}
      </p>
      {day.lodging && (
        <StopAttachments
          attachments={day.lodging.attachments}
          allowPhotos
          signedIn={signedIn}
          travelers={walletTravelers}
          onChange={(attachments) => onSaveLodging({ ...day.lodging!, attachments })}
        />
      )}
      {day.lodging && editingLodging && (
        <LodgingForm
          startDate={day.date}
          initial={day.lodging}
          units={units}
          onAdd={async (l) => { if (await onSaveLodging(l) === false) return false; setEditingLodging(false); }}
          onRemove={() => { onRemoveLodging(day.lodging!.id); setEditingLodging(false); }}
          onCancel={() => setEditingLodging(false)}
        />
      )}

      {/* Filling the day in, on the day. Both forms open with this date
          already set, so nothing has to be chosen twice. */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--gold-light)] pt-3">
        <details className="w-full"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-[var(--navy)]">+ Add something</summary><div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setAdding(adding === "stop" ? null : "stop")} className="border border-[var(--gold-light)] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]">
          {adding === "stop" ? "Close" : "+ Stop"}
        </button>
        <button type="button" onClick={() => setAdding(adding === "hotel" ? null : "hotel")} className="border border-[var(--gold-light)] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]">
          {adding === "hotel" ? "Close" : day.lodging ? "+ Change where you sleep" : "+ Where you sleep"}
        </button>
        <button type="button" onClick={() => setAdding(adding === "flight" ? null : "flight")} className="border border-[var(--gold-light)] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]">
          {adding === "flight" ? "Close" : "+ Flight"}
        </button>
        </div></details>
      </div>

      {adding === "stop" && (
        <ActivityForm
          startDate={day.date}
          units={units}
          onAdd={async (a) => {
            if (await onAddStop({ ...a, date: a.date || day.date }) === false) return false;
            setAdding(null);
          }}
          itineraries={itineraries}
        />
      )}
      {adding === "hotel" && (
        <LodgingForm
          startDate={day.date}
          units={units}
          onAdd={async (l) => {
            if (await onSaveLodging(l) === false) return false;
            setAdding(null);
          }}
        />
      )}
      {/* The same form as the one at the top, so the flight-number lookup is
          here too — the day you are looking at is the day you have the
          booking email open for. */}
      {adding === "flight" && (
        <FlightForm
          startDate={day.date}
          units={units}
          onAdd={async (f) => {
            if (await onAddFlight(f) === false) return false;
            setAdding(null);
          }}
          onCancel={() => setAdding(null)}
        />
      )}

      {/* Free time is offered on every day, because a day with three stops
          still has an evening in it and the traveler is the one who knows.
          The single exception is a day spent in the air, where there is no
          free time to fill. */}
      {flyingAllDay ? (
        <p className="mt-4 border-t border-[var(--gold-light)] pt-3 text-xs leading-5 text-stone-500">
          In the air most of this day — nothing to fill.
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--gold-light)] pt-3">
          <span className={`text-[11px] font-bold uppercase tracking-[0.1em] ${hasFreeTime ? "text-[var(--gold-ink)]" : "text-stone-400"}`}>
            {hasFreeTime ? `Free time — about ${day.freeHours} h` : "Free time"}
          </span>
          {/* "Nearby" surfaces only cemeteries/kevarim (lib/nearby.ts), and each
              suggestion links to /cemeteries/[slug] — a guide-only path that
              307-redirects to the kosher domain and breaks the installed
              itineraries app. So it is a kosher-brand feature: hidden here, the
              same as the kosher-food-near-this-day block below. */}
          {DIRECTORY_SEARCH_IS_PUBLIC && !itineraries && canSuggest && <button type="button" onClick={showNearby} className="border border-[var(--gold-light)] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]">Nearby</button>}
          {!guest && <button type="button" onClick={askAi} disabled={loadingAi} className="border border-[var(--gold-light)] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)] disabled:opacity-60">{loadingAi ? "Getting ideas…" : "Ideas for free time"}</button>}
        </div>
      )}
      {nearby && (
        <div className="mt-3 text-sm text-stone-600">
          {nearby.length === 0 ? <p className="text-stone-400">No listed sites found within range.</p> : (
            <ul className="space-y-1">{nearby.map((n) => (
              <li key={n.href} className="flex flex-wrap items-center gap-2">
                <Link href={n.href} className="font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-2">{n.name}</Link>
                <span className="text-stone-400">· {formatKm(n.km)}</span>
                {/* One click drops the listed place onto this day as a stop.
                    No coordinates come back with the suggestion, so it lands
                    without a travel-time until an address is added — which the
                    edit form does. */}
                <button
                  type="button"
                  onClick={() => {
                    onAddStop({ id: uid(), name: n.name, href: n.href, date: day.date });
                    setNearby((cur) => (cur ? cur.filter((x) => x.href !== n.href) : cur));
                  }}
                  className="ml-auto border border-[var(--gold-light)] px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]"
                >
                  Add to this day
                </button>
              </li>
            ))}</ul>
          )}
        </div>
      )}
      {ai && (
        <div className="mt-3 border border-[var(--gold-light)] bg-white text-sm text-stone-700">
          {/* Scrolls rather than clipping when the assistant gives several ideas. */}
          <div className="max-h-72 overflow-y-auto overscroll-contain p-3">
            {ai.suggestions?.length ? (
              <>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--gold-ink)]">AI ideas — check the details before you rely on them</p>
                <ul className="space-y-2">
                  {ai.suggestions.map((s) => (
                    <li key={s.name} className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--navy)]">{s.name}</span>
                      {s.note ? <span className="text-stone-500">· {s.note}</span> : null}
                      <button
                        type="button"
                        onClick={() => {
                          onAddStop({ id: uid(), name: s.name, notes: s.note, date: day.date });
                          setAi((cur) => (cur ? { ...cur, suggestions: cur.suggestions?.filter((x) => x.name !== s.name) } : cur));
                        }}
                        className="ml-auto border border-[var(--gold-light)] px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]"
                      >
                        Add to this day
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : ai.text ? <AssistantAnswer answer={ai.text} /> : <p className="text-stone-500">{ai.reason}</p>}
          </div>
        </div>
      )}
      {DIRECTORY_SEARCH_IS_PUBLIC && !itineraries && anchor?.coordinates && (
        <details className="group/food mt-4 rounded-xl border border-[var(--gold-light)] bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[var(--navy)] marker:content-none">
            Kosher food near this day
            <span aria-hidden="true" className="text-lg text-[var(--gold-ink)] transition-transform group-open/food:rotate-180">⌄</span>
          </summary>
          <div className="border-t border-[var(--gold-light)] p-3">
            <KosherNearby coordinates={anchor.coordinates} radiusKm={12} showAddToTrip heading="Kosher food near this day's stops" />
          </div>
        </details>
      )}
      </div>
    </details>
  );
}

// ---- Small pieces -----------------------------------------------------

// Change anything about a stop that is already on the route — how long you
// stay, the time, a phone number, the address, or which day it belongs to.
function EditStopForm({ activity, allDates, onSave, onRemove, onCancel }: {
  activity: ItinActivity;
  allDates: Array<{ date: string; label: string }>;
  onSave: (a: ItinActivity) => Promise<boolean | void> | void;
  onRemove: () => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<ItinActivity>({ ...activity });
  return (
    <FormShell title="Edit this stop" submitLabel="Save changes" onSubmit={() => onSave(f)} onRemove={onRemove} onCancel={onCancel}>
        <Field label="Name"><input className={inputClass} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Address"><AddressAutocomplete value={f.address ?? ""} onChange={(address, coords) => setF({ ...f, address, coordinates: coords || f.coordinates })} className={inputClass} placeholder="Start typing the address…" /></Field>
        <Field label="Coordinates"><input className={inputClass} value={f.coordinates ?? ""} onChange={(e) => setF({ ...f, coordinates: e.target.value })} placeholder="lat, lng — needed for travel time" /></Field>
        <Field label="Day"><select className={inputClass} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, order: undefined })}><option value="">Not scheduled</option>{allDates.map((d, i) => <option key={d.date} value={d.date}>Day {i + 1} — {d.label}</option>)}</select></Field>
        <Field label="Start time"><input type="time" className={inputClass} value={f.startTime ?? ""} onChange={(e) => setF({ ...f, startTime: e.target.value })} /></Field>
        <Field label="How long (minutes)"><input type="number" min={0} step={15} className={inputClass} value={f.durationMins ?? ""} onChange={(e) => setF({ ...f, durationMins: Number(e.target.value) || undefined })} placeholder="90" /></Field>
        <Field label="Phone"><input type="tel" className={inputClass} value={f.phone ?? ""} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Link"><input type="text" inputMode="url" className={inputClass} value={f.href ?? ""} onChange={(e) => setF({ ...f, href: e.target.value })} onBlur={(e) => setF({ ...f, href: normalizeExternalLink(e.target.value) })} placeholder="https://…" /></Field>
        <Field label="Notes"><input className={inputClass} value={f.notes ?? ""} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </FormShell>
  );
}

function TimeSource({ source }: { source?: "google" | "osrm" }) {
  if (source === "google") {
    return <span className="normal-case tracking-normal text-emerald-700" title="From Google Maps, for an ordinary day's traffic">· Google Maps</span>;
  }
  if (source === "osrm") {
    return <span className="normal-case tracking-normal text-stone-400" title="Measured on real roads, but with no traffic allowance — treat it as a floor">· road routing, no traffic</span>;
  }
  return <span className="normal-case tracking-normal text-stone-400" title="Our own estimate — routing was not available for this leg">· estimate</span>;
}

// A transfer to/from the hotel or the airport — travel that also eats the day.
function TransferLine({ leg }: { leg?: TravelLeg }) {
  if (!leg) return null;
  return (
    <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-400">
      🚗 {leg.label} — {formatKm(leg.km)} · {leg.measured ? "" : "≈"}{formatDuration(leg.minutes)} <TimeSource source={leg.source} />{" "}
      <a
        href={directionsBetweenUrl({ coordinates: leg.fromCoordinates }, { coordinates: leg.toCoordinates })}
        target="_blank"
        rel="noreferrer"
        className="normal-case tracking-normal text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-2"
      >
        exact time →
      </a>
    </p>
  );
}

function Stat({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return (
    <div>
      <p className={`font-[family-name:var(--font-display)] text-2xl ${warn ? "text-red-700" : "text-[var(--navy)]"}`}>{value}</p>
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-stone-500">{label}</p>
    </div>
  );
}

function BookingList({ title, items, onRemove, onEdit }: {
  title: string;
  items: Array<{ id: string; label: string; sub: string }>;
  onRemove: (id: string) => void;
  /** Present when the entry can be opened and changed rather than only deleted. */
  onEdit?: (id: string) => void;
}) {
  return (
    <details className="group border border-[var(--gold-light)] bg-[#FAF8F3]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 marker:content-none">
        <span className={caption}>{title} ({items.length})</span>
        <span aria-hidden="true" className="text-lg leading-none text-[var(--gold-ink)] transition-transform group-open:rotate-180">⌄</span>
      </summary>
      <ul className="space-y-2 border-t border-[var(--gold-light)] px-4 pb-4 pt-3">
        {items.length === 0 ? <li className="text-sm text-stone-400">None yet.</li> : items.map((it) => (
          <li key={it.id} className="flex items-start justify-between gap-2 text-sm">
            <span className="min-w-0"><span className="font-semibold text-[var(--navy)]">{it.label}</span><br /><span className="text-xs text-stone-500">{it.sub}</span></span>
            <span className="flex shrink-0 items-center gap-2">
              {onEdit && (
                <button type="button" onClick={() => onEdit(it.id)} className="border border-[var(--gold)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white">Edit</button>
              )}
              <button type="button" onClick={() => onRemove(it.id)} aria-label={`Remove ${it.label}`} className="text-xs text-stone-400 hover:text-red-700">✕</button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Adding a flight, and editing one already on the trip.
 *
 * The same form does both on purpose. A flight that can only be deleted and
 * re-entered loses its connections and its booking reference, and a second
 * form built just for editing would drift away from this one — different
 * fields, a lookup on one and not the other.
 */
function FlightForm({ startDate, initial, units, onAdd, onRemove, onCancel }: {
  startDate: string;
  /** The flight being edited. Absent when adding a new one. */
  initial?: ItinFlight;
  /** On a trip with more than one unit, who this flight is for. */
  units?: Array<{ unitKey: string; label: string }>;
  onAdd: (f: ItinFlight) => Promise<boolean | void> | void;
  onRemove?: () => void;
  onCancel?: () => void;
}) {
  const guest = useContext(GuestContext);
  const [draftId] = useState(uid);
  const [f, setF] = useState<Partial<ItinFlight>>(initial ?? { date: startDate });
  const [lookupNo, setLookupNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  // The onward segment, looked up by its own number.
  const [legNo, setLegNo] = useState("");
  const [legBusy, setLegBusy] = useState(false);
  const [legStatus, setLegStatus] = useState("");

  // Seeded during render rather than after it: as an effect the date box was
  // painted empty once before the trip's start date dropped into it.
  useOnValueChange(startDate, () => {
    if (startDate) setF((prev) => (prev.date ? prev : { ...prev, date: startDate }));
  });

  function updateFlight(patch: Partial<ItinFlight>) {
    setF((prev) => ({ ...prev, ...patch }));
    if (error) setError("");
  }

  function submitFlight() {
    const from = f.from?.trim();
    const to = f.to?.trim();
    const date = f.date?.trim();
    const missing = [
      !from ? "departure airport" : "",
      !to ? "arrival airport" : "",
      !date ? "flight date" : "",
    ].filter(Boolean);
    if (missing.length) {
      setError(`Please add the ${missing.join(", ")}.`);
      return;
    }
    return onAdd({
      // Editing keeps the id, so the flight is changed rather than replaced —
      // its connections and its booking reference come with it.
      id: initial?.id ?? draftId,
      from: from!,
      to: to!,
      date: date!,
      airline: f.airline?.trim() || undefined,
      flightNo: f.flightNo?.trim() || undefined,
      departTime: f.departTime,
      arriveTime: f.arriveTime,
      arriveDate: f.arriveDate,
      stops: (f.stops ?? []).filter((x) => x.airport.trim()),
      notes: f.notes,
      confirmation: f.confirmation?.trim() || undefined,
      bookedOnSite: initial?.bookedOnSite ?? false,
      unitKey: f.unitKey || undefined,
      // Canceled: true while ticked. Unticked after it was canceled sends false
      // (reinstated), so the app brings its reminder back. Never marked: absent.
      ...(f.cancelled === true
        ? { cancelled: true }
        : initial?.cancelled === true || initial?.cancelled === false
          ? { cancelled: false }
          : {}),
    });
  }

  // A red-eye is worked out from the times rather than asked about — almost
  // nobody fills in an arrival date, and a flight landing the morning after is
  // the normal way to reach Europe. This shows what was worked out while the
  // times are being typed, so a wrong reading can be corrected on the spot
  // instead of quietly putting the landing on the wrong day.
  const overnight = useMemo(
    () =>
      f.date
        ? readOvernightFlight({
            id: "draft",
            from: f.from ?? "",
            to: f.to ?? "",
            date: f.date,
            departTime: f.departTime,
            arriveTime: f.arriveTime,
            arriveDate: f.arriveDate,
            stops: f.stops,
          })
        : null,
    [f],
  );

  async function runLookup() {
    const flightNumber = lookupNo.trim();
    if (!flightNumber) { setStatus("Enter a flight number to look up."); return; }
    const date = f.date || startDate;
    if (!date) { setStatus("Choose the flight date first."); return; }
    setBusy(true);
    setStatus("Looking up…");
    try {
      const res = await fetch("/api/flights/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flightNumber, date }),
      });
      const data = await res.json();
      if (data?.available && data.flight) {
        setF((prev) => ({ ...prev, ...data.flight }));
        setError("");
        setStatus(
          `Found: ${data.flight.airline || data.flight.flightNo} ${data.flight.from} → ${data.flight.to}` +
            (data.moreResults ? ` (+${data.moreResults} more — edit if needed)` : ""),
        );
      } else {
        setStatus(data?.reason || "Flight not found — enter the details by hand.");
      }
    } catch {
      setStatus("Lookup failed — enter the details by hand.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Add the next segment of the same ticket by its flight number.
   *
   * A ticket routed JFK → Amsterdam → Kraków is two flight numbers, and both
   * are printed on it, so the natural thing is to type the second one. Doing
   * that in the box at the top would overwrite the first segment; entering it
   * as a separate flight is what made the planner invent a free day in
   * Amsterdam. This extends the journey instead: where it lands now becomes a
   * connection, and the journey now ends where the new segment ends.
   */
  async function addNextSegment() {
    const flightNumber = legNo.trim();
    if (!flightNumber) { setLegStatus("Enter the next flight number."); return; }
    if (!f.to?.trim()) { setLegStatus("Fill in where this flight lands first — that becomes the connection."); return; }
    // The onward leg leaves on the day this one lands, which is not always the
    // day it left. Asking the schedule service for the wrong date finds nothing.
    const date = f.date
      ? flightArrivalDate({ id: "draft", from: f.from ?? "", to: f.to ?? "", date: f.date, departTime: f.departTime, arriveTime: f.arriveTime, arriveDate: f.arriveDate, stops: f.stops })
      : startDate;
    if (!date) { setLegStatus("Choose the flight date first."); return; }
    setLegBusy(true);
    setLegStatus("Looking up…");
    try {
      const res = await fetch("/api/flights/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flightNumber, date }),
      });
      const data = await res.json();
      const next = data?.available ? data.flight : null;
      if (!next) {
        setLegStatus(data?.reason || `No flight ${flightNumber} found on ${date} — add the stop by hand below.`);
        return;
      }
      setF((prev) => ({
        ...prev,
        stops: [
          ...(prev.stops ?? []),
          {
            // Where the journey stands now is the connection. The airport comes
            // from the segment just looked up, so "AMS" and "Amsterdam (AMS)"
            // cannot disagree with each other later.
            airport: next.from || prev.to || "",
            arriveTime: prev.arriveTime,
            departTime: next.departTime,
            overnight: Boolean(next.date && prev.arriveDate && next.date > prev.arriveDate),
          },
          ...(next.stops ?? []),
        ],
        to: next.to,
        arriveTime: next.arriveTime,
        arriveDate: next.arriveDate || (next.date && prev.date && next.date > prev.date ? next.date : prev.arriveDate),
      }));
      setLegNo("");
      setError("");
      setLegStatus(`Added: ${next.airline || next.flightNo} ${next.from} → ${next.to}. The journey now ends at ${next.to}.`);
    } catch {
      setLegStatus("Lookup failed — add the stop by hand below.");
    } finally {
      setLegBusy(false);
    }
  }

  return (
    <FormShell
      title={initial ? "Edit this flight" : "Add a flight"}
      submitLabel={initial ? "Save the flight" : "Add flight"}
      error={error}
      onRemove={onRemove}
      onCancel={onCancel}
      onSubmit={submitFlight}
    >
      {!guest && (
      <div className="sm:col-span-2 lg:col-span-3 rounded-md border border-[var(--gold-light)] bg-[#FAF8F3] p-3">
        <span className={caption}>Auto-fill from a flight number</span>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input className={`${inputClass} mt-0 w-32`} value={lookupNo} onChange={(e) => setLookupNo(e.target.value)} placeholder="e.g. LY1" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void runLookup(); } }} />
          <button type="button" onClick={() => void runLookup()} disabled={busy} className="border border-[var(--navy)] bg-white px-4 py-2 text-xs font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white disabled:opacity-50">{busy ? "…" : "Look up"}</button>
          <span className="text-xs text-stone-600">Uses the date below.</span>
        </div>
        {status && <p className="mt-2 text-xs text-[var(--navy)]">{status}</p>}
      </div>
      )}
      {/* allowGroups={false} — a booked flight lands at one specific airport,
          never "all airports in the city", which is a search-time idea. */}
      <Field label="From *"><AirportAutocomplete required allowGroups={false} value={f.from ?? ""} onChange={(v) => updateFlight({ from: v })} className={inputClass} placeholder="City or airport — e.g. New York, JFK" /></Field>
      <Field label="To *"><AirportAutocomplete required allowGroups={false} value={f.to ?? ""} onChange={(v) => updateFlight({ to: v })} className={inputClass} placeholder="City or airport — e.g. Kyiv, KBP" /></Field>
      <Field label="Airline"><input className={inputClass} value={f.airline ?? ""} onChange={(e) => setF({ ...f, airline: e.target.value })} /></Field>
      <Field label="Flight #"><input className={inputClass} value={f.flightNo ?? ""} onChange={(e) => setF({ ...f, flightNo: e.target.value })} placeholder="e.g. LY1" /></Field>
      <Field label="Date *"><DateField ariaLabel="Flight date" required className={inputClass} value={f.date ?? ""} onChange={(date) => updateFlight({ date })} /></Field>
      <Field label="Departs"><input type="time" className={inputClass} value={f.departTime ?? ""} onChange={(e) => setF({ ...f, departTime: e.target.value })} /></Field>
      <Field label="Arrives"><input type="time" className={inputClass} value={f.arriveTime ?? ""} onChange={(e) => setF({ ...f, arriveTime: e.target.value })} /></Field>
      <Field label="Landing date"><DateField ariaLabel="Landing date" className={inputClass} min={f.date} value={f.arriveDate ?? ""} onChange={(arriveDate) => setF({ ...f, arriveDate })} /></Field>
      <Field label="Booking reference"><input className={inputClass} value={f.confirmation ?? ""} onChange={(e) => setF({ ...f, confirmation: e.target.value })} placeholder="e.g. XR4K9T" /></Field>
      <Field label="Arrival terminal"><input className={inputClass} value={f.arrivalTerminal ?? ""} onChange={(e) => setF({ ...f, arrivalTerminal: e.target.value })} placeholder="e.g. 1" /></Field>
      <Field label="Baggage belt"><input className={inputClass} value={f.baggageBelt ?? ""} onChange={(e) => setF({ ...f, baggageBelt: e.target.value })} placeholder="When known" /></Field>
      <label className="sm:col-span-2 lg:col-span-3 flex items-center gap-2 text-sm text-[var(--navy)]">
        <input type="checkbox" checked={f.cancelled === true} onChange={(e) => setF({ ...f, cancelled: e.target.checked })} className="h-4 w-4 accent-[var(--navy)]" />
        This flight is canceled
      </label>
      {units && units.length > 1 && (
        <Field label="Who is this for">
          <select className={inputClass} value={f.unitKey ?? ""} onChange={(e) => setF({ ...f, unitKey: e.target.value || undefined })}>
            <option value="">Everyone on the trip</option>
            {units.map((u) => <option key={u.unitKey} value={u.unitKey}>{u.label}</option>)}
          </select>
        </Field>
      )}

      {overnight?.note && (
        <p className={`sm:col-span-2 lg:col-span-3 border-l-4 px-3 py-2 text-xs leading-5 ${overnight.detected ? "border-[var(--gold)] bg-[var(--cream)] text-[var(--navy)]" : "border-stone-300 bg-stone-50 text-stone-600"}`}>
          <strong>{overnight.detected ? "Overnight flight" : "Landing date"}</strong> — {overnight.note}
          {overnight.detected && " Leave the landing date empty and this is what will be used; fill it in only to correct it."}
        </p>
      )}

      {/* Connections belong to this one journey. Entering them as separate
          flights made the planner think the traveler had arrived, needed a bed
          in the connecting city, and had a free day there. */}
      <div className="sm:col-span-2 lg:col-span-3 rounded-md border border-[var(--gold-light)] bg-[#FAF8F3] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={caption}>Stops on the way (connections)</span>
          <button
            type="button"
            onClick={() => setF({ ...f, stops: [...(f.stops ?? []), { airport: "" }] })}
            className="border border-[var(--navy)] bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white"
          >
            + Add a stop
          </button>
        </div>

        {/* The second flight number on the ticket, entered as what it is: the
            next segment of this journey, not a second journey. */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-stone-600">Next segment by flight number</span>
          <input
            className={`${inputClass} mt-0 w-32`}
            value={legNo}
            onChange={(e) => setLegNo(e.target.value)}
            placeholder="e.g. KL1361"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addNextSegment(); } }}
          />
          <button
            type="button"
            onClick={() => void addNextSegment()}
            disabled={legBusy}
            className="border border-[var(--navy)] bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white disabled:opacity-50"
          >
            {legBusy ? "…" : "Add segment"}
          </button>
        </div>
        {legStatus && <p className="mt-2 text-xs text-[var(--navy)]">{legStatus}</p>}

        {(f.stops ?? []).length === 0 ? (
          <p className="mt-2 text-xs leading-5 text-stone-600">
            If it connects, add the stop here rather than entering a second flight.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {(f.stops ?? []).map((stop, i) => (
              <div key={i} className="grid gap-2 border border-[var(--gold-light)] bg-white p-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]">
                <label className="block">
                  <span className={caption}>Stop {i + 1}</span>
                  <AirportAutocomplete
                    allowGroups={false}
                    value={stop.airport}
                    onChange={(v) => setF({ ...f, stops: (f.stops ?? []).map((x, j) => (j === i ? { ...x, airport: v } : x)) })}
                    className={inputClass}
                    placeholder="Connecting airport"
                  />
                </label>
                <label className="block">
                  <span className={caption}>Lands</span>
                  <input type="time" className={inputClass} value={stop.arriveTime ?? ""} onChange={(e) => setF({ ...f, stops: (f.stops ?? []).map((x, j) => (j === i ? { ...x, arriveTime: e.target.value } : x)) })} />
                </label>
                <label className="block">
                  <span className={caption}>Leaves</span>
                  <input type="time" className={inputClass} value={stop.departTime ?? ""} onChange={(e) => setF({ ...f, stops: (f.stops ?? []).map((x, j) => (j === i ? { ...x, departTime: e.target.value } : x)) })} />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => setF({ ...f, stops: (f.stops ?? []).filter((_, j) => j !== i) })}
                    aria-label={`Remove stop ${i + 1}`}
                    className="min-h-[38px] px-2 text-xs text-stone-400 transition hover:text-red-700"
                  >
                    Remove
                  </button>
                </div>
                <label className="block sm:col-span-4">
                  <span className={caption}>Notes for this stop</span>
                  <input className={inputClass} value={stop.notes ?? ""} onChange={(e) => setF({ ...f, stops: (f.stops ?? []).map((x, j) => (j === i ? { ...x, notes: e.target.value } : x)) })} placeholder="Terminal change, long wait, whether you can leave the airport" />
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--navy)] sm:col-span-4">
                  <input type="checkbox" checked={Boolean(stop.overnight)} onChange={(e) => setF({ ...f, stops: (f.stops ?? []).map((x, j) => (j === i ? { ...x, overnight: e.target.checked } : x)) })} className="h-4 w-4 accent-[var(--navy)]" />
                  The onward flight leaves the next day
                </label>
                {/* Both times given is enough to say how long the wait is, and
                    a wait past eight hours is treated as a night in transit
                    without anybody having to tick the box. */}
                {(() => {
                  const wait = layoverMinutes(stop);
                  if (wait === null) return null;
                  const held = stop.overnight || wait >= 8 * 60;
                  return (
                    <p className={`sm:col-span-4 text-xs leading-5 ${held ? "font-semibold text-[var(--navy)]" : "text-stone-500"}`}>
                      {formatDuration(wait)} between flights
                      {held ? " — long enough that this counts as the night, so no hotel is asked for here." : "."}
                    </p>
                  );
                })()}
              </div>
            ))}
          </div>
        )}
      </div>
    </FormShell>
  );
}

function LodgingForm({ startDate, initial, units, onAdd, onRemove, onCancel }: {
  startDate: string;
  /** The stay being changed. Absent when adding a new one. */
  initial?: ItinLodging;
  /** On a trip with more than one unit, who this stay is for. */
  units?: Array<{ unitKey: string; label: string }>;
  onAdd: (l: ItinLodging) => Promise<boolean | void> | void;
  onRemove?: () => void;
  onCancel?: () => void;
}) {
  const guest = useContext(GuestContext);
  const [draftId] = useState(uid);
  const [l, setL] = useState<Partial<ItinLodging>>(initial ?? { type: "hotel", checkIn: startDate });
  const overnight = l.type === "overnight-transit";

  function pickLodging(g: LodgingResult) {
    setL((prev) => ({ ...prev, name: g.name, address: g.address ?? prev.address, phone: g.phone ?? prev.phone, notes: prev.notes || g.notes }));
  }

  // From the general hotel lookup (any hotel, anywhere) — unlike the
  // researched list above, this one carries the hotel's own coordinates, so
  // picking it also fills the map pin and the drive times.
  function pickPlace(p: PlaceLodgingResult) {
    setL((prev) => ({ ...prev, name: p.name, address: p.address ?? prev.address, coordinates: p.coordinates ?? prev.coordinates, phone: p.phone ?? prev.phone }));
  }

  // A stay is a number of nights, so check-out is the next day at the
  // earliest — "exclusive" in lib/date-range.
  const checkIn = l.checkIn ?? startDate;
  const checkOutTooEarly = rangeIsBackwards(checkIn, l.checkOut ?? "", "exclusive");
  const minCheckOut = earliestEnd(checkIn, "exclusive");

  return (
    <FormShell
      title={initial ? "Edit where you sleep" : "Add lodging / where you sleep"}
      submitLabel={initial ? "Save" : "Add"}
      error={checkOutTooEarly ? "Check-out has to be at least the day after check-in." : ""}
      onRemove={onRemove}
      onCancel={onCancel}
      onSubmit={() => {
        if (checkOutTooEarly) return;
        if ((overnight || l.name) && checkIn) {
          return onAdd({
            // Editing keeps the id, so the stay is changed rather than replaced
            // and a second hotel does not appear on the same night.
            id: initial?.id ?? draftId,
            type: (l.type as LodgingType) || "hotel",
            name: l.name || (overnight ? "bus/flight" : ""),
            address: l.address,
            coordinates: l.coordinates,
            phone: l.phone,
            checkIn,
            checkOut: overnight ? nextDate(checkIn) : l.checkOut || nextDate(checkIn),
            notes: l.notes,
            confirmation: l.confirmation?.trim() || undefined,
            bookedOnSite: initial?.bookedOnSite ?? false,
            unitKey: l.unitKey || undefined,
          });
        }
      }}
    >
      {!overnight && !guest && (
        <div className="sm:col-span-2 lg:col-span-3 rounded-md border border-[var(--gold-light)] bg-[#FAF8F3] p-3">
          {/* Our own listed lodging is private to the owner now (lib/public-access.ts);
              the Google hotel search below is open to everyone. */}
          {DIRECTORY_SEARCH_IS_PUBLIC && (
            <>
              <span className={caption}>Pick from our listed lodging</span>
              <LodgingPicker onPick={pickLodging} />
            </>
          )}
          <span className={`${caption} ${DIRECTORY_SEARCH_IS_PUBLIC ? "mt-3 " : ""}block`}>{DIRECTORY_SEARCH_IS_PUBLIC ? "…or search any hotel" : "Search any hotel"}</span>
          <HotelPlacePicker onPick={pickPlace} />
          <p className="mt-2 text-[11px] text-stone-500">Confirm rates and availability directly, or type your own below.</p>
        </div>
      )}
      <Field label="Type"><select className={inputClass} value={l.type ?? "hotel"} onChange={(e) => setL({ ...l, type: e.target.value as LodgingType })}><option value="hotel">Hotel / guesthouse</option><option value="overnight-transit">Overnight bus / flight (sleep in transit)</option><option value="other">Other (family, apartment…)</option></select></Field>
      {!overnight && <Field label="Name *"><input required className={inputClass} value={l.name ?? ""} onChange={(e) => setL({ ...l, name: e.target.value })} /></Field>}
      {overnight && <Field label="Bus or flight"><input className={inputClass} value={l.name ?? ""} placeholder="e.g. overnight bus to Uman" onChange={(e) => setL({ ...l, name: e.target.value })} /></Field>}
      {!overnight && <Field label="Address"><AddressAutocomplete value={l.address ?? ""} onChange={(address, coords) => setL({ ...l, address, coordinates: coords || l.coordinates })} className={inputClass} placeholder="Start typing the hotel address…" /></Field>}
      {!overnight && <Field label="Phone"><input type="tel" className={inputClass} value={l.phone ?? ""} onChange={(e) => setL({ ...l, phone: e.target.value })} placeholder="Front desk / host" /></Field>}
      <Field label={overnight ? "Night of *" : "Check-in *"}><DateField ariaLabel="Check-in date" required className={inputClass} value={checkIn} onChange={(nextIn) => {
        // Pushing check-in past check-out carries check-out with it.
        setL({ ...l, checkIn: nextIn, checkOut: correctedEnd(nextIn, l.checkOut ?? "", "exclusive") });
      }} /></Field>
      {!overnight && <Field label="Check-out *"><DateField ariaLabel="Check-out date" required className={inputClass} min={minCheckOut} value={l.checkOut ?? ""} onChange={(checkOut) => setL({ ...l, checkOut: correctedEnd(checkIn, checkOut, "exclusive") })} /></Field>}
      {!overnight && <Field label="Booking reference"><input className={inputClass} value={l.confirmation ?? ""} onChange={(e) => setL({ ...l, confirmation: e.target.value })} placeholder="What the hotel gave you" /></Field>}
      <Field label="Notes"><input className={inputClass} value={l.notes ?? ""} onChange={(e) => setL({ ...l, notes: e.target.value })} placeholder="Late check-in, parking, breakfast…" /></Field>
      {units && units.length > 1 && (
        <Field label="Who is this for">
          <select className={inputClass} value={l.unitKey ?? ""} onChange={(e) => setL({ ...l, unitKey: e.target.value || undefined })}>
            <option value="">Everyone on the trip</option>
            {units.map((u) => <option key={u.unitKey} value={u.unitKey}>{u.label}</option>)}
          </select>
        </Field>
      )}
    </FormShell>
  );
}

// Search-and-pick lodging from the site's researched accommodations.
/**
 * The four lookups behind the pickers below. AT MODULE SCOPE ON PURPOSE:
 * useDebouncedSearch depends on the function it is given, and one rebuilt
 * every render would restart the debounce every render — the exact failure
 * debouncing exists to prevent. Declared here, each is the same function
 * for ever.
 */
async function searchJson<T>(url: string): Promise<T[]> {
  const res = await fetch(url);
  const data = await res.json();
  return (data.results ?? []) as T[];
}

const searchLodging = (q: string) => searchJson<LodgingResult>(`/api/lodging/search?q=${encodeURIComponent(q)}`);
const searchPlaceLodging = (q: string) => searchJson<PlaceLodgingResult>(`/api/lodging/places-search?q=${encodeURIComponent(q)}`);
const searchKevarim = (q: string) => searchJson<KeverResult>(`/api/kevarim/search?q=${encodeURIComponent(q)}`);
const searchAttractions = (q: string) => searchJson<AttractionResult>(`/api/attractions/search?q=${encodeURIComponent(q)}`);

function LodgingPicker({ onPick }: { onPick: (g: LodgingResult) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const { results } = useDebouncedSearch<LodgingResult>(q, { minLength: 2, delayMs: 200, search: searchLodging });

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div ref={boxRef} className="relative mt-1">
      <input
        className={inputClass}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="Search by place or city — e.g. Uman, Lizhensk, guesthouse…"
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-30 max-h-72 overflow-auto border border-[var(--gold)] bg-[#FAF8F3] shadow-[0_16px_36px_rgba(23,45,82,.14)]">
          {results.map((g, i) => (
            <li key={`${g.name}-${i}`}>
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); onPick(g); setQ(""); setOpen(false); }}
                className="block w-full px-3 py-2 text-left hover:bg-[var(--cream)]"
              >
                <span className="text-sm font-semibold text-[var(--navy)]">{g.name}</span>
                <span className="block text-xs text-stone-500">{g.city}{g.phone ? ` · ${g.phone}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Search-and-pick any hotel, worldwide — the general lookup, not the site's
// own researched list. See lib/hotel-places.ts.
function HotelPlacePicker({ onPick }: { onPick: (p: PlaceLodgingResult) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  // `loading` is gone: it is not a thing to raise and lower, it is not yet
  // having the answer to what is in the box.
  const { results, searching: loading } = useDebouncedSearch<PlaceLodgingResult>(q, {
    minLength: 3,
    delayMs: 350,
    search: searchPlaceLodging,
  });

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div ref={boxRef} className="relative mt-1">
      <input
        className={inputClass}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="Search any hotel by name — e.g. Marriott Vienna…"
        autoComplete="off"
      />
      {open && loading && q.trim().length >= 3 && (
        <p className="absolute left-0 right-0 top-full z-30 border border-[var(--gold-light)] bg-[#FAF8F3] px-3 py-2 text-xs text-stone-500 shadow-[0_16px_36px_rgba(23,45,82,.14)]">
          Searching…
        </p>
      )}
      {open && !loading && results.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-30 max-h-72 overflow-auto border border-[var(--gold)] bg-[#FAF8F3] shadow-[0_16px_36px_rgba(23,45,82,.14)]">
          {results.map((p, i) => (
            <li key={`${p.name}-${i}`}>
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); onPick(p); setQ(""); setOpen(false); }}
                className="block w-full px-3 py-2 text-left hover:bg-[var(--cream)]"
              >
                <span className="text-sm font-semibold text-[var(--navy)]">{p.name}</span>
                {p.address && <span className="block text-xs text-stone-500">{p.address}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ActivityForm({ startDate, units, onAdd, itineraries = false }: {
  startDate: string;
  /** On a trip with more than one unit, who this stop is for. */
  units?: Array<{ unitKey: string; label: string }>;
  onAdd: (a: ItinActivity) => Promise<boolean | void> | void;
  itineraries?: boolean;
}) {
  const [draftId] = useState(uid);
  const [a, setA] = useState<Partial<ItinActivity>>({ date: startDate });

  function pickKever(k: KeverResult) {
    setA((prev) => ({
      ...prev,
      name: k.name,
      yiddishName: k.yiddishName,
      address: k.address,
      coordinates: k.coordinates || prev.coordinates,
      href: k.href,
      phone: k.phone ?? prev.phone,
      keverSlug: k.slug,
      country: k.country,
      notes: prev.notes || k.notes,
    }));
  }

  // The other half of a day. Deliberately does NOT set keverSlug — that field
  // is what makes the itinerary read the burials live off our cemetery data,
  // and a museum has none.
  function pickAttraction(x: AttractionResult) {
    setA((prev) => ({
      ...prev,
      name: x.name,
      yiddishName: undefined,
      address: x.address ?? `${x.city}, ${x.country}`,
      coordinates: x.coordinates || prev.coordinates,
      href: x.website || x.href,
      keverSlug: undefined,
      country: x.country,
      // The Shabbos line first — it is the fact that decides whether the day
      // works at all — then whatever practical note came with the entry.
      notes: prev.notes || x.notes || undefined,
    }));
  }

  return (
    <FormShell title="Add an activity / stop" onSubmit={() => { if (a.name) return onAdd({ id: draftId, name: a.name, yiddishName: a.yiddishName, address: a.address, coordinates: a.coordinates, date: a.date ?? "", startTime: a.startTime, durationMins: a.durationMins, href: a.href, phone: a.phone, keverSlug: a.keverSlug, country: a.country, notes: a.notes, bookedOnSite: false, unitKey: a.unitKey || undefined }); }}>
      {/* Searching our own listings is private to the owner now
          (lib/public-access.ts). A traveler types the name and picks the
          address from Google's suggestions below. */}
      {DIRECTORY_SEARCH_IS_PUBLIC && (
      <div className="sm:col-span-2 lg:col-span-3 rounded-md border border-[var(--gold-light)] bg-[#FAF8F3] p-3">
        {!itineraries && (
          <>
            <span className={caption}>Add a kever from our list</span>
            <KeverPicker onPick={pickKever} />
          </>
        )}
        <span className={`${caption} mt-3 block`}>
          {itineraries ? "Search a place — a sight, a restaurant, a museum…" : "…or any place: a sight, a kosher restaurant, a shul, a mikvah"}
        </span>
        <AttractionPicker onPick={pickAttraction} itineraries={itineraries} />
        {a.keverSlug && <p className="mt-2 text-xs font-semibold text-emerald-700">Filled from our directory: {a.name}.</p>}
      </div>
      )}
      <Field label="Name *"><input required className={inputClass} value={a.name ?? ""} onChange={(e) => setA({ ...a, name: e.target.value })} placeholder={itineraries ? "Museum, meal, activity…" : "Kever, museum, meal…"} /></Field>
      <Field label="Address"><AddressAutocomplete value={a.address ?? ""} onChange={(address, coords) => setA({ ...a, address, coordinates: coords || a.coordinates })} className={inputClass} placeholder="Start typing the address…" /></Field>
      <Field label="Coordinates"><input className={inputClass} value={a.coordinates ?? ""} placeholder="Auto-filled from the address" onChange={(e) => setA({ ...a, coordinates: e.target.value })} /></Field>
      <Field label="Phone"><input type="tel" className={inputClass} value={a.phone ?? ""} onChange={(e) => setA({ ...a, phone: e.target.value })} placeholder="Contact number for this stop" /></Field>
      <Field label="Link"><input type="text" inputMode="url" className={inputClass} value={a.href ?? ""} onChange={(e) => setA({ ...a, href: e.target.value })} onBlur={(e) => setA({ ...a, href: normalizeExternalLink(e.target.value) })} placeholder={itineraries ? "https://… (map, booking, website)" : "https://… (map, booking, our kever page)"} /></Field>
      <Field label="Date (leave empty to let the planner place it)"><DateField ariaLabel="Stop date" className={inputClass} value={a.date ?? ""} onChange={(date) => setA({ ...a, date })} /></Field>
      <Field label="Time"><input type="time" className={inputClass} value={a.startTime ?? ""} onChange={(e) => setA({ ...a, startTime: e.target.value })} /></Field>
      <Field label="Duration (min)"><input type="number" min={0} className={inputClass} value={a.durationMins ?? ""} onChange={(e) => setA({ ...a, durationMins: Number(e.target.value) || undefined })} /></Field>
      <Field label="Notes"><input className={inputClass} value={a.notes ?? ""} onChange={(e) => setA({ ...a, notes: e.target.value })} /></Field>
      {units && units.length > 1 && (
        <Field label="Who is this for">
          <select className={inputClass} value={a.unitKey ?? ""} onChange={(e) => setA({ ...a, unitKey: e.target.value || undefined })}>
            <option value="">Everyone on the trip</option>
            {units.map((u) => <option key={u.unitKey} value={u.unitKey}>{u.label}</option>)}
          </select>
        </Field>
      )}
    </FormShell>
  );
}

// Search-and-pick a kever from the site's own directory; fills the whole form.
function KeverPicker({ onPick }: { onPick: (k: KeverResult) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const { results } = useDebouncedSearch<KeverResult>(q, { minLength: 2, delayMs: 200, search: searchKevarim });

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div ref={boxRef} className="relative mt-1">
      <input
        className={inputClass}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="Search a kever, city, or tzaddik — e.g. Uman, Lizhensk, Baba Sali…"
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-30 max-h-72 overflow-auto border border-[var(--gold)] bg-[#FAF8F3] shadow-[0_16px_36px_rgba(23,45,82,.14)]">
          {results.map((k) => (
            <li key={k.slug}>
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); onPick(k); setQ(""); setOpen(false); }}
                className="block w-full px-3 py-2 text-left hover:bg-[var(--cream)]"
              >
                <span className="text-sm font-semibold text-[var(--navy)]">{k.name}</span>
                {k.yiddishName ? <span className="ml-2 text-sm text-stone-500">{k.yiddishName}</span> : null}
                <span className="block text-xs text-stone-500">{[k.city, k.country].filter(Boolean).join(", ")}{k.coordinates ? "" : " · location — confirm locally"}</span>
                {k.burials?.length ? <span className="block text-xs text-[var(--gold-ink)]">{burialSummary(k.burials)}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Search-and-pick something to do from the site's own listings. Same shape as
// KeverPicker; kept separate because the two answer different questions and a
// single box searching both would bury one under the other.
function AttractionPicker({ onPick, itineraries = false }: { onPick: (x: AttractionResult) => void; itineraries?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const { results } = useDebouncedSearch<AttractionResult>(q, { minLength: 2, delayMs: 200, search: searchAttractions });

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div ref={boxRef} className="relative mt-1">
      <input
        className={inputClass}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder={itineraries ? "Search a place — a sight, a restaurant, a museum…" : "Search a place — a sight, a kosher restaurant, a shul, a mikvah…"}
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-30 max-h-72 overflow-auto border border-[var(--gold)] bg-[#FAF8F3] shadow-[0_16px_36px_rgba(23,45,82,.14)]">
          {results.map((x) => (
            <li key={x.slug}>
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); onPick(x); setQ(""); setOpen(false); }}
                className="block w-full px-3 py-2 text-left hover:bg-[var(--cream)]"
              >
                <span className="text-sm font-semibold text-[var(--navy)]">{x.name}</span>
                <span className="block text-xs text-stone-500">{[x.city, x.country, x.kind].filter(Boolean).join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The shell around "add a flight / a hotel / a stop".
 *
 * A real <form> with a real submit button, so the browser stops on a missing
 * required field and points at it. It used to be a div with a plain button
 * that checked the fields itself and simply did nothing when one was empty —
 * you pressed Add, nothing happened, and there was nothing to say why.
 */
function FormShell({ title, children, onSubmit, error, submitLabel = "Add", onRemove, onCancel }: {
  title: string;
  children: React.ReactNode;
  onSubmit: () => void | Promise<boolean | void>;
  error?: string;
  submitLabel?: string;
  /** Editing an existing entry: delete it, or back out without saving. */
  onRemove?: () => void;
  onCancel?: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [saveError, setSaveError] = useState("");
  const fields = Children.toArray(children);
  const isOptionalDetail = (field: React.ReactNode) => isValidElement<{ label?: string }>(field) && typeof field.props.label === "string" && /^(Coordinates|Phone|Link|Duration|Notes|Booking reference|Room|Confirmation|Contact|Price|Cost|Terminal|Seat)/i.test(field.props.label);
  const basics = fields.filter(field => !isOptionalDetail(field));
  const details = fields.filter(isOptionalDetail);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (submitLock.current) return;
        submitLock.current = true; setSubmitting(true); setSaveError("");
        try {
          if (await onSubmit() === false) setSaveError("Could not save. Your details are still here; try again.");
        } catch { setSaveError("Could not save. Please try again."); }
        finally { submitLock.current = false; setSubmitting(false); }
      }}
      className="mt-5 border-t border-[var(--gold-light)] pt-5"
    >
      <fieldset disabled={submitting}>
      <legend className="text-sm font-bold text-[var(--navy)]">{title}</legend>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{basics}</div>
      {details.length > 0 && <details className="mt-4 rounded-md border border-[var(--color-border-subtle)] p-3"><summary className="cursor-pointer text-sm font-semibold text-[var(--navy)]">More details (optional)</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{details}</div></details>}
      {(error || saveError) && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{error || saveError}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" disabled={Boolean(error) || submitting} className="border border-[var(--navy)] bg-[var(--navy)] px-5 py-2.5 text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:bg-[var(--gold)] hover:border-[var(--gold)] disabled:opacity-50">{submitting ? "Saving…" : submitLabel}</button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="border border-[var(--gold-light)] px-4 py-2.5 text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]">Cancel</button>
        )}
        {onRemove && (
          <button type="button" onClick={onRemove} className="ml-auto px-3 py-2.5 text-xs font-bold uppercase tracking-[0.12em] text-stone-400 transition hover:text-red-700">Remove</button>
        )}
      </div>
      </fieldset>
    </form>  );
}

/**
 * One labelled field. A label ending in "*" marks it required and colors the
 * star, so the promise on the label and the rule in the box are the same
 * thing rather than two things that can drift apart.
 */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const required = label.trim().endsWith("*");
  return (
    <label className="block">
      <span className={caption}>
        {required ? label.trim().slice(0, -1).trim() : label}
        {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      </span>
      {children}
    </label>
  );
}


// ---- Who is coming ---------------------------------------------------
// Adding your family to your own trip is not the same as sharing it with
// another account: a child has no login, and you still need their name on the
// printed itinerary and counted when you book rooms and seats.

const TRAVELER_KINDS: Array<{ value: NonNullable<ItinTraveler["kind"]>; label: string }> = [
  { value: "adult", label: "Adult" },
  { value: "child", label: "Child" },
  { value: "infant", label: "Infant" },
];

function LegacyTravelerShareLink({ tripId, traveler }: { tripId: string | null; traveler: ItinTraveler }) {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [hasCode, setHasCode] = useState(Boolean(traveler.hasOwnAccess));
  const [pendingAction, setPendingAction] = useState<"replace" | "revoke" | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function updateCode(action: "ensure" | "replace" | "revoke" = "ensure") {
    if (!tripId) return;
    setBusy(true);
    setError("");
    setNotice("");
    setCopied(false);
    try {
      const res = await fetch("/api/account/traveler-share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripId, travelerId: traveler.id, action }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || (action !== "revoke" && !data?.shareId)) {
        setError(data?.error || "Could not update this code.");
        return;
      }
      setCode(data.shareId ?? "");
      setHasCode(Boolean(data.shareId));
      setPendingAction(null);
      if (action === "revoke") setNotice("Code revoked.");
      if (action === "replace") setNotice("Old code revoked. Copy the new code to share it.");
    } catch {
      // A network-level failure rejects before res.ok is read, so without this
      // the button just re-enabled with nothing said. Tell the advisor.
      setError("Could not update this code. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 flex w-full min-w-0 flex-wrap items-center gap-3 text-sm">
      {code ? (
        <>
          <input readOnly aria-label={`${traveler.name || "Traveler"}’s trip code`} value={code}
            className="min-w-0 flex-1 truncate border border-[var(--gold-light)] bg-[#FAF8F3] px-2 py-1 text-[var(--navy)]"
            onFocus={(event) => event.target.select()} />
          <button type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(code); setCopied(true); }
            catch { setError("Select the code to copy it."); }
          }} className="font-semibold underline">{copied ? "Copied" : "Copy code"}</button>
          <a href={`/t/${encodeURIComponent(code)}/app`} className="font-semibold underline">Open traveler app</a>
          <TravelerLinkShare key={code} code={code} disabled={busy || Boolean(pendingAction)} />
          <p className="w-full text-stone-600">Share this link or code only with {traveler.name || "this traveler"}.</p>
        </>
      ) : (
        <button type="button" onClick={() => void updateCode()} disabled={busy || !tripId} className="font-semibold underline disabled:opacity-40">
          {hasCode ? "Show personal trip code" : "Create personal trip code"}
        </button>
      )}
      {hasCode && !pendingAction && (
        <>
          <button type="button" disabled={busy} onClick={() => setPendingAction("replace")} className="underline">Replace code</button>
          <button type="button" disabled={busy} onClick={() => setPendingAction("revoke")} className="text-red-800 underline">Revoke code</button>
        </>
      )}
      {pendingAction && (
        <div className="w-full rounded border border-stone-300 p-3">
          <p>{pendingAction === "replace" ? "The old code will stop working. Share the new code with this traveler." : "This traveler’s code will stop working."}</p>
          <button type="button" disabled={busy} onClick={() => void updateCode(pendingAction)} className="mr-4 mt-2 font-semibold underline">
            {pendingAction === "replace" ? "Confirm replacement" : "Confirm revocation"}
          </button>
          <button type="button" disabled={busy} onClick={() => setPendingAction(null)} className="underline">Cancel</button>
        </div>
      )}
      {notice && <p role="status" className="w-full">{notice}</p>}
      {error && <p role="alert" className="w-full text-red-700">{error}</p>}
    </div>
  );
}

function TravelerShareLink({ tripId, traveler, privateInvites, tripSaving }: { tripId: string | null; traveler: ItinTraveler; privateInvites: boolean; tripSaving: boolean }) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [emailed, setEmailed] = useState(false);

  async function invite(action: "invite" | "revoke" | "link") {
    if (!tripId) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/account/traveler-share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripId, travelerId: traveler.id, action: privateInvites && action === "invite" ? "email" : action }),
      });
      const data = await res.json().catch(() => null);
      if (action === "revoke" && res.ok) { setLink(""); setEmailed(false); setRevoked(true); return; }
      if (!res.ok || !data?.shareId) {
        setError(data?.error || "Could not create that link.");
        return;
      }
      setRevoked(false);
      setCopied(false);
      setLink(`${window.location.origin}/t/${data.shareId}/app`);
      setEmailed(data.emailed === true);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (privateInvites && !tripId) return null;

  return (
    <div className="mt-1.5 w-full space-y-2 text-xs">
      {privateInvites && emailed && <p role="status">Invitation email sent.</p>}
      {privateInvites && link && <div className="space-y-1"><p className="text-slate-600">Personal invitation for {traveler.email}. Only that account can use it.</p><input aria-label="Personal invitation link" readOnly value={link} onFocus={e => e.target.select()} className={inputClass}/><button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => void navigator.clipboard.writeText(link).then(()=>setCopied(true)).catch(()=>setError("Select the link to copy it."))}>{copied ? "Copied" : "Copy personal invitation"}</button></div>}
      {privateInvites && !link && !revoked && traveler.hasOwnAccess && <button type="button" disabled={busy || tripSaving} onClick={()=>void invite("link")} className="min-h-11 px-2 font-semibold underline">Show personal code</button>}
      {link && !privateInvites ? (
        <>
          <input aria-label="Traveler invite link" readOnly value={link} className={inputClass} onFocus={(event) => event.target.select()} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="inline-flex min-h-11 items-center px-2 font-semibold underline underline-offset-4" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => setError("Select the link to copy it."))}>{copied ? "Copied" : "Copy invite"}</button>

          </div>
        </>
      ) : (
        <button type="button" onClick={() => void invite("invite")} disabled={busy || !tripId || tripSaving || (privateInvites && !traveler.email?.includes("@"))} className="inline-flex min-h-11 items-center px-2 font-semibold underline underline-offset-4">
          {privateInvites ? (emailed || traveler.hasOwnAccess && !revoked ? "Resend invitation email" : "Email invitation") : traveler.hasOwnAccess ? "Get invite link" : "Create access link"}
        </button>
      )}
      {privateInvites && !revoked && (link || traveler.hasOwnAccess) && <button type="button" disabled={busy || tripSaving} onClick={() => void invite("revoke")} className="inline-flex min-h-11 items-center px-2 font-semibold underline underline-offset-4">Revoke invite</button>}
      {revoked && <p role="status">Invite revoked.</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}

function TravelersPanel({
  travelers,
  onChange,
  bookingFor,
  onBookingFor,
  tripId,
  privateInvites = false,
  tripSaving = false,
}: {
  travelers: ItinTraveler[];
  onChange: (t: ItinTraveler[]) => void;
  bookingFor?: "self" | "someone-else";
  onBookingFor: (answer: "self" | "someone-else", traveler?: ItinTraveler) => void;
  tripId?: string | null;
  privateInvites?: boolean;
  tripSaving?: boolean;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<NonNullable<ItinTraveler["kind"]>>("adult");
  const viewer = useViewer();

  function add() {
    const trimmed = name.trim();
    if (!trimmed) return;
    onChange([...travelers, { id: uid(), name: trimmed, kind }]);
    setName("");
    setKind("adult");
  }

  const update = (id: string, patch: Partial<ItinTraveler>) =>
    onChange(travelers.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const remove = (id: string) => onChange(travelers.filter((t) => t.id !== id));

  const traveling = travelers.filter(t => t.traveling !== false);
  const adults = traveling.filter((t) => (t.kind ?? "adult") === "adult").length;
  const children = traveling.filter((t) => t.kind === "child").length;
  const infants = traveling.filter((t) => t.kind === "infant").length;

  return (
    <section className="border-0 bg-transparent p-1 sm:p-2">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">Trip participants</h2>
        {travelers.length > 0 && (
          <p className="text-xs font-semibold text-stone-500">
            {traveling.length} {traveling.length === 1 ? "traveler" : "travelers"}
            {children || infants ? ` · ${adults} adult${adults === 1 ? "" : "s"}${children ? `, ${children} child${children === 1 ? "" : "ren"}` : ""}${infants ? `, ${infants} infant${infants === 1 ? "" : "s"}` : ""}` : ""}
          </p>
        )}
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">
        Only people traveling count toward rooms, seats and your printed traveler list.
      </p>

      {/* Asked once, and only of somebody signed in — there is no name to add
          otherwise. Answering "I am going" puts them on the list straight
          away rather than making them type a name we already know. */}
      {viewer?.signedIn && !bookingFor && (
        <div className="mt-4 border-l-4 border-[var(--gold)] bg-[var(--cream)] px-4 py-3">
          <p className="font-semibold text-[var(--navy)]">Traveling on this trip, or arranging it for somebody else</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                onBookingFor("self", { id: uid(), name: viewer.name?.trim() || viewer.id || "Me", kind: "adult", email:viewer.id?.includes("@") ? viewer.id : undefined })
              }
              className="min-h-[40px] border border-[var(--navy)] bg-[var(--navy)] px-4 text-xs font-bold uppercase tracking-[0.1em] text-white transition hover:border-[var(--gold)] hover:bg-[var(--gold)]"
            >
              I am traveling
            </button>
            <button
              type="button"
              onClick={() => onBookingFor("someone-else", {id:uid(),name:viewer.name?.trim() || "Me",kind:"adult",traveling:false,email:viewer.id?.includes("@")?viewer.id:undefined})}
              className="min-h-[40px] border border-[var(--gold)] px-4 text-xs font-bold uppercase tracking-[0.1em] text-[var(--navy)] transition hover:bg-[var(--cream-deep)]"
            >
              I am arranging it for somebody else
            </button>
          </div>
        </div>
      )}

      {bookingFor === "someone-else" && (
        <p className="mt-4 text-sm leading-6 text-stone-600">
          Add the people who are traveling below. You can organize without traveling.
        </p>
      )}

      {travelers.length > 0 && (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {travelers.map((t) => (
            <li key={t.id} className="flex min-w-0 flex-wrap items-center gap-2 border border-[var(--gold-light)] bg-white px-3 py-2">
              <input
                value={t.name}
                onChange={(e) => update(t.id, { name: e.target.value })}
                aria-label="Traveler name"
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm font-semibold text-[var(--navy)] outline-none"
              />
              <label className="flex min-h-11 w-full items-center gap-2 text-sm"><input type="checkbox" checked={t.traveling !== false} onChange={e=>update(t.id,{traveling:e.target.checked})}/> Traveling on this trip</label>
              <label className="w-full text-xs font-semibold">Trip access<select className="mt-1 w-full min-h-11 rounded-lg border px-2 text-sm" value={t.participantRole??""} onChange={e=>update(t.id,{participantRole:e.target.value==="co-organizer"?"co-organizer":e.target.value==="viewer"?"viewer":undefined})}><option value="">Traveler access</option><option value="co-organizer">Co-organizer · edit shared plans</option><option value="viewer">Viewer</option></select></label>
              <span className="text-xs font-semibold">{viewer?.id && t.email===viewer.id ? "Trip owner · " : ""}{t.traveling !== false ? "Traveler" : "Not traveling"}{t.participantRole ? " · "+(t.participantRole==="co-organizer"?"Co-organizer":"Viewer") : ""}</span>
              <select
                disabled={t.traveling === false}
                value={t.kind ?? "adult"}
                onChange={(e) => update(t.id, { kind: e.target.value as ItinTraveler["kind"] })}
                aria-label={`${t.name || "Traveler"} type`}
                className="border border-[var(--gold-light)] bg-[#FAF8F3] py-1 pl-2 text-xs text-[var(--navy)] outline-none"
              >
                {TRAVELER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
              <button
                type="button"
                onClick={() => remove(t.id)}
                aria-label={`Remove ${t.name || "traveler"}`}
                className="min-h-11 px-2 text-xs text-stone-400 transition hover:text-red-700"
              >
                Remove
              </button>
              <input
                value={t.family ?? ""}
                onChange={(e) => update(t.id, { family: e.target.value })}
                aria-label={`${t.name || "Traveler"}'s family or group`}
                placeholder="Family / group (optional)"
                className="min-w-0 flex-1 border border-[var(--gold-light)] bg-[#FAF8F3] px-2 py-1 text-xs text-[var(--navy)] outline-none"
              />
              {privateInvites && <label className="w-full">
                <span className={caption}>Traveler’s sign-in email</span>
                <input type="email" value={t.email ?? ""} onChange={(event) => update(t.id, { email: event.target.value })} className={inputClass} />
              </label>}
              {privateInvites ? <TravelerShareLink tripId={tripId ?? null} traveler={t} privateInvites tripSaving={tripSaving} /> : <LegacyTravelerShareLink tripId={tripId ?? null} traveler={t} />}
            </li>
          ))}
        </ul>
      )}
      {privateInvites && tripId ? <TripIdentityPanel tripId={tripId} /> : null}

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1">
          <span className={caption}>Add a traveler</span>
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            placeholder="Name"
          />
        </label>
        <label>
          <span className={caption}>Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as NonNullable<ItinTraveler["kind"]>)} className={inputClass}>
            {TRAVELER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
        <button
          type="button"
          onClick={add}
          disabled={!name.trim()}
          className="min-h-[42px] border border-[var(--navy)] bg-[var(--navy)] px-5 text-xs font-bold uppercase tracking-[0.1em] text-white transition hover:bg-[var(--gold)] hover:border-[var(--gold)] disabled:opacity-40"
        >
          + Add
        </button>
      </div>
    </section>
  );
}



/**
 * Book the flights, once you know who is going.
 *
 * The head count and the dates are the two things you need before you can look
 * at seats, and by this point in the page both are known — so the link carries
 * them rather than asking for them a second time on the other side.
 */
function BookFlightsPanel({ itin }: { itin: Itinerary }) {
  const booking = useBookingLink();

  const params = new URLSearchParams();
  if (itin.startDate) params.set("depart", itin.startDate);
  if (itin.endDate) params.set("return", itin.endDate);
  // Where they are starting from and heading to, when a flight already says so.
  const first = itin.flights[0];
  if (first?.from) params.set("from", first.from);
  if (first?.to) params.set("to", first.to);
  // Never a bare `/book`: the owner can have that path behind an access code,
  // and a planner button that opens a password box is the same broken journey
  // as the one in the footer. See lib/booking-access.ts.
  const href = booking.searchIsPublic ? searchHref("flights", Object.fromEntries(params)) : bookingHref(booking, Object.fromEntries(params));

  return (
    <div className="mt-5">
      <Link
        href={href}
        className="inline-flex min-h-[44px] items-center border border-[var(--navy)] bg-[var(--navy)] px-5 py-3 text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:border-[var(--gold)] hover:bg-[var(--gold)]"
      >
        Book flights
      </Link>
    </div>
  );
}
/**
 * One journey on a day card — connections included.
 *
 * A flight with a stopover is one journey, so it reads as one line:
 * JFK → WAW → KRK, with the wait on the ground shown under it. Entering it as
 * two separate flights used to make the planner believe the traveler had
 * arrived, spent a day in the connecting city, and needed a hotel there.
 */
function FlightLine({ flight, direction, landsSameDay, onEdit, onEditLeg }: {
  flight: ItinFlight & { legs?: ItinFlight[] };
  direction: "arrive" | "depart";
  /** Takes off and lands the same day, so this one line is the whole journey. */
  landsSameDay?: boolean;
  onEdit?: () => void;
  /** Open one leg of a journey that was entered as more than one flight. */
  onEditLeg?: (id: string) => void;
}) {
  const stops = flight.stops ?? [];
  const airline = [flight.airline, flight.flightNo].filter(Boolean).join(" ");
  // Entered as separate flights and read back as one. Say so, because a
  // traveler who typed two lines and sees one needs to know nothing was lost —
  // and because the way to undo it is to book a room in the connecting city.
  const joinedFrom = flight.legs && flight.legs.length > 1 ? flight.legs.length : 0;
  return (
    <div className="text-sm text-[var(--navy)]">
      <p>
        ✈️{" "}
        {direction === "depart"
          ? <>{flightJourneyLabel(flight)}</>
          : <>{flightJourneyLabel(flight)}</>}
        {" — "}
        <span className="font-semibold">{flightRouteLabel(flight)}</span>
        {airline ? ` (${airline})` : ""}
        {stops.length > 0 && (
          <span className="ml-2 text-xs font-semibold text-[var(--gold-ink)]">
            {stops.length === 1 ? "1 stop" : `${stops.length} stops`}
          </span>
        )}
        {flight.confirmation && (
          <span className="ml-2 text-xs font-semibold text-stone-500">ref {flight.confirmation}</span>
        )}
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="ml-2 border border-[var(--gold)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white"
          >
            Edit
          </button>
        )}
      </p>
      {stops.map((stop, i) => <LayoverLine key={`${stop.airport}-${i}`} stop={stop} onEditLeg={onEditLeg} />)}
      {joinedFrom > 0 && (
        <p className="ml-5 mt-1 text-xs leading-5 text-stone-500">
          {joinedFrom} flights you entered, read as one journey. Booking a hotel or planning a stop in the
          connecting city separates them again.
        </p>
      )}
    </div>
  );
}

function LayoverLine({ stop, onEditLeg }: { stop: FlightStop; onEditLeg?: (id: string) => void }) {
  const mins = layoverMinutes(stop);
  const long = stop.overnight || (mins ?? 0) >= 8 * 60;
  const tight = mins !== null && mins < 60;
  return (
    <p className="ml-5 mt-0.5 text-xs leading-5 text-stone-500">
      ↳ Stop in {stop.airport}
      {stop.arriveTime && stop.departTime ? ` — in ${stop.arriveTime}, out ${stop.departTime}` : ""}
      {mins !== null && <span className={`ml-1 font-semibold ${tight ? "text-red-700" : long ? "text-amber-800" : "text-stone-500"}`}>({formatDuration(mins)}{long ? " · overnight in transit" : tight ? " · tight connection" : ""})</span>}
      {stop.notes ? <span className="ml-1">· {stop.notes}</span> : null}
      {/* The onward flight is a record of its own, so it can be opened and
          changed here rather than only from the top of the page. */}
      {stop.legId && onEditLeg && (
        <button
          type="button"
          onClick={() => onEditLeg(stop.legId!)}
          className="ml-2 border border-[var(--gold-light)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white"
        >
          Edit onward leg
        </button>
      )}
    </p>
  );
}
