[... earlier output omitted: 2067 lines, 121610 characters dropped from the start ...]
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
          ? <>Depart {flight.from}{flight.departTime ? ` at ${flight.departTime}` : ""}{landsSameDay && flight.arriveTime ? `, land ${flight.to} at ${flight.arriveTime}` : ""}</>
          : <>Arrive {flight.to}{flight.arriveTime ? ` at ${flight.arriveTime}` : ""}</>}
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
