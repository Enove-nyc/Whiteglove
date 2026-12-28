import type { ItinActivity, Itinerary } from "@/data/itinerary";

/**
 * Public sample itineraries anyone can read and copy into the planner
 * (owner, 19 November 2026: yes to public sample-itinerary pages).
 *
 * WHY THEY EXIST. With the directory admin-only, the public site was a home
 * page, a planner and partner links — nothing a person searching "three days in
 * Rome" would ever find. Each of these is a page people search for and a
 * straight way into the planner, with the partner searches beside it.
 *
 * THE SAME RULE AS THE LAKE COMO SAMPLE (data/sample-itinerary.ts): every PLACE
 * is a real landmark at its real coordinates, and nothing is named that would
 * be a claim about a booking — no hotel, no airline, no flight number, no
 * price. Where a stay would sit, the trip names the AREA to stay in, and the
 * page offers the partner search for it.
 *
 * Dates are placeholders; copying a sample preserves the day order until the
 * traveller chooses their own start date (shiftItinerary below).
 */

export type SampleItinerary = {
  slug: string;
  city: string;
  country: string;
  /** What a person searches for, and the page's heading. */
  title: string;
  /** One line for the index card and the search result. */
  summary: string;
  /** A short paragraph above the days. */
  intro: string;
  /** Where to stay, as an area — what the hotel search is run for. */
  stayArea: string;
  /** The airport to fly into, as the flight search's "To" box reads it. */
  airport: string;
  itinerary: Itinerary;
  /** Accommodation search for every overnight base of a multi-city trip. */
  stayAreas?: string[];
  /** Official destination or transport guidance, not booking promises. */
  sources?: { label: string; href: string }[];
};

type Stop = [date: string, time: string, minutes: number, name: string, address: string, coordinates: string, notes: string];

function stops(prefix: string, rows: Stop[]): ItinActivity[] {
  const order = new Map<string, number>();
  return rows.map(([date, startTime, durationMins, name, address, coordinates, notes], i) => {
    const n = (order.get(date) ?? 0) + 1;
    order.set(date, n);
    return { id: `${prefix}-${i + 1}`, date, startTime, durationMins, order: n, name, address, coordinates, notes };
  });
}

export const SAMPLE_ITINERARIES: SampleItinerary[] = [
  {
    slug: "three-days-in-rome",
    city: "Rome",
    country: "Italy",
    title: "Rome",
    summary: "Three full days plus departure morning.",
    intro:
      "Three full days, grouped so each one stays in one part of the city: the ancient center, the Vatican, then the piazzas, Trastevere and the Tiber. Most of it is walkable from a stay near Piazza Navona or the Pantheon.",
    stayArea: "Rome historic center",
    airport: "Rome (FCO)",
    itinerary: {
      title: "Rome",
      startDate: "2027-05-04",
      endDate: "2027-05-07",
      dayStartTime: "09:00",
      travelers: [],
      flights: [],
      lodging: [
        {
          id: "rome-stay",
          type: "hotel",
          name: "Your hotel near Piazza Navona",
          address: "Piazza Navona, Rome",
          coordinates: "41.8992, 12.4731",
          checkIn: "2027-05-04",
          checkOut: "2027-05-07",
          notes: "The historic center puts the Pantheon, Trevi and Trastevere within a walk. Your own itinerary names the property and the booking reference.",
        },
      ],
      activities: stops("rome", [
        ["2027-05-04", "09:00", 180, "The Colosseum", "Piazza del Colosseo, Rome", "41.8902, 12.4922", "Timed entry; book ahead, and the combined ticket covers the Forum and the Palatine."],
        ["2027-05-04", "12:30", 150, "The Roman Forum and the Palatine Hill", "Via della Salara Vecchia, Rome", "41.8925, 12.4853", "Same ticket as the Colosseum. Little shade, so take water."],
        ["2027-05-04", "16:30", 60, "Piazza Venezia and the Capitoline Hill", "Piazza del Campidoglio, Rome", "41.8933, 12.4828", "Michelangelo's square, and the view back over the Forum."],
        ["2027-05-05", "09:00", 210, "The Vatican Museums and the Sistine Chapel", "Viale Vaticano, Rome", "41.9065, 12.4536", "Book a timed entry; the queue without one can take hours. Shoulders and knees covered."],
        ["2027-05-05", "13:30", 90, "St Peter's Basilica", "Piazza San Pietro, Vatican City", "41.9022, 12.4539", "Free to enter; the climb to the dome is ticketed."],
        ["2027-05-05", "16:00", 60, "Castel Sant'Angelo and the bridge of angels", "Lungotevere Castello 50, Rome", "41.9031, 12.4663", "Walk back towards the center across Ponte Sant'Angelo."],
        ["2027-05-06", "09:00", 45, "The Pantheon", "Piazza della Rotonda, Rome", "41.8986, 12.4769", "Ticketed entry; it opens early and is quietest first thing."],
        ["2027-05-06", "10:00", 45, "The Trevi Fountain", "Piazza di Trevi, Rome", "41.9009, 12.4833", "Busy all day; earlier is calmer."],
        ["2027-05-06", "11:00", 45, "The Spanish Steps", "Piazza di Spagna, Rome", "41.9060, 12.4828", "Sitting on the steps is not allowed; the view from the top is the point."],
        ["2027-05-06", "14:00", 120, "Campo de' Fiori", "Campo de' Fiori, Rome", "41.8956, 12.4722", "The market square, then the side streets toward the river. Nothing to book."],
        ["2027-05-06", "17:00", 120, "Trastevere and Santa Maria in Trastevere", "Piazza di Santa Maria in Trastevere, Rome", "41.8894, 12.4700", "Across the river on foot: narrow lanes and one of Rome's oldest churches."],
        ["2027-05-07", "09:30", 90, "Piazza Navona, and a last walk", "Piazza Navona, Rome", "41.8992, 12.4731", "A slow morning before checking out and heading to the airport."],
      ]),
    },
  },
  {
    slug: "four-days-in-paris",
    city: "Paris",
    country: "France",
    title: "Five days in Paris",
    summary: "The Louvre, the Eiffel Tower, the islands, Montmartre and the Marais, one area a day.",
    intro:
      "Five days that each keep to one side of the city, so more of the time is spent looking than travelling: the islands and the Left Bank, the Louvre and the Tuileries, the Eiffel Tower and the Seine, then Montmartre and the Marais.",
    stayArea: "Le Marais, Paris",
    airport: "Paris (CDG)",
    itinerary: {
      title: "Five days in Paris",
      startDate: "2027-05-11",
      endDate: "2027-05-15",
      dayStartTime: "09:00",
      travelers: [],
      flights: [],
      lodging: [
        {
          id: "paris-stay",
          type: "hotel",
          name: "Your hotel in the Marais",
          address: "Le Marais, Paris",
          coordinates: "48.8566, 2.3622",
          checkIn: "2027-05-11",
          checkOut: "2027-05-15",
          notes: "Central, walkable to the islands and the Louvre, and well served by the Métro. Your own itinerary names the property and the booking reference.",
        },
      ],
      activities: stops("paris", [
        ["2027-05-11", "09:30", 90, "Notre-Dame Cathedral", "6 Parvis Notre-Dame, Paris", "48.8530, 2.3499", "Reopened after the restoration; entry is free and a timed slot shortens the wait."],
        ["2027-05-11", "11:15", 60, "Sainte-Chapelle", "10 Boulevard du Palais, Paris", "48.8554, 2.3450", "The stained glass is best on a bright morning. Ticketed, with security at the Palais de Justice."],
        ["2027-05-11", "14:30", 120, "The Latin Quarter and the Luxembourg Gardens", "Jardin du Luxembourg, Paris", "48.8462, 2.3372", "Through the Left Bank's streets to the gardens, with room to sit."],
        ["2027-05-12", "09:00", 210, "The Louvre", "Rue de Rivoli, Paris", "48.8606, 2.3376", "Book a timed entry and pick two or three wings rather than trying to see it all."],
        ["2027-05-12", "13:30", 90, "The Tuileries Garden and Place de la Concorde", "Jardin des Tuileries, Paris", "48.8635, 2.3275", "A flat walk west from the Louvre."],
        ["2027-05-12", "15:30", 120, "Musée d'Orsay", "1 Rue de la Légion d'Honneur, Paris", "48.8600, 2.3266", "Across the river from the Tuileries; the Impressionists are on the top floor."],
        ["2027-05-13", "09:30", 150, "The Eiffel Tower", "Champ de Mars, Paris", "48.8584, 2.2945", "Book the lift ahead for a set time; the stairs to the second floor are an option for the energetic."],
        ["2027-05-13", "13:00", 60, "Trocadéro", "Place du Trocadéro, Paris", "48.8616, 2.2893", "The classic view of the tower from across the river."],
        ["2027-05-13", "15:00", 75, "A boat on the Seine", "Port de la Conférence, Paris", "48.8638, 2.3058", "An hour past the monuments from the river; several companies sail from here."],
        ["2027-05-13", "17:00", 60, "The Arc de Triomphe and the Champs-Élysées", "Place Charles de Gaulle, Paris", "48.8738, 2.2950", "Reach the arch by the underpass, not across the roundabout."],
        ["2027-05-14", "09:30", 150, "Montmartre and the Sacré-Cœur", "35 Rue du Chevalier de la Barre, Paris", "48.8867, 2.3431", "The funicular saves the steepest climb. The basilica is free."],
        ["2027-05-14", "14:30", 150, "The Marais and Place des Vosges", "Place des Vosges, Paris", "48.8556, 2.3655", "Old streets, small museums and the city's oldest planned square, close to where you stay."],
        ["2027-05-15", "09:30", 90, "A last walk by the Seine", "Île Saint-Louis, Paris", "48.8517, 2.3567", "A quiet island morning before checking out."],
      ]),
    },
  },
  {
    slug: "four-days-in-london",
    city: "London",
    country: "United Kingdom",
    title: "Five days in London",
    summary: "Westminster, the Tower, the great free museums and a day by the river.",
    intro:
      "Five days built around London's neighbourhoods, with the big free museums used to fill the gaps. Westminster and the royal parks, the City and the Tower, Bloomsbury and the South Bank, then South Kensington.",
    stayArea: "Covent Garden, London",
    airport: "London (LHR)",
    itinerary: {
      title: "Five days in London",
      startDate: "2027-05-18",
      endDate: "2027-05-22",
      dayStartTime: "09:00",
      travelers: [],
      flights: [],
      lodging: [
        {
          id: "london-stay",
          type: "hotel",
          name: "Your hotel near Covent Garden",
          address: "Covent Garden, London",
          coordinates: "51.5117, -0.1240",
          checkIn: "2027-05-18",
          checkOut: "2027-05-22",
          notes: "Central and walkable to Westminster, the National Gallery and the South Bank. Your own itinerary names the property and the booking reference.",
        },
      ],
      activities: stops("london", [
        ["2027-05-18", "09:30", 120, "Westminster Abbey", "20 Deans Yard, London", "51.4994, -0.1273", "Ticketed for visitors; closed to sightseeing on Sundays."],
        ["2027-05-18", "12:00", 45, "The Houses of Parliament and Big Ben", "Parliament Square, London", "51.4995, -0.1248", "Seen from the square and from Westminster Bridge."],
        ["2027-05-18", "13:30", 90, "St James's Park to Buckingham Palace", "The Mall, London", "51.5014, -0.1419", "Through the park to the palace; check the date if you want the Changing of the Guard."],
        ["2027-05-18", "16:00", 90, "The National Gallery and Trafalgar Square", "Trafalgar Square, London", "51.5089, -0.1283", "Free to enter."],
        ["2027-05-19", "09:00", 180, "The Tower of London", "Tower Hill, London", "51.5081, -0.0759", "Go straight to the Crown Jewels at opening, before the queue builds."],
        ["2027-05-19", "12:30", 45, "Tower Bridge", "Tower Bridge Road, London", "51.5055, -0.0754", "Walk across; the high walkways are ticketed."],
        ["2027-05-19", "14:00", 90, "Borough Market", "8 Southwark Street, London", "51.5055, -0.0910", "Along the river on the south side; busiest at lunchtime."],
        ["2027-05-19", "16:00", 90, "St Paul's Cathedral", "St Paul's Churchyard, London", "51.5138, -0.0984", "Cross by the Millennium Bridge. Ticketed; the galleries are a climb."],
        ["2027-05-20", "09:30", 180, "The British Museum", "Great Russell Street, London", "51.5194, -0.1270", "Free to enter. Pick a few rooms rather than the whole building."],
        ["2027-05-20", "14:00", 120, "Tate Modern and the South Bank", "Bankside, London", "51.5076, -0.0994", "Free to enter, then west along the river."],
        ["2027-05-20", "16:30", 60, "The London Eye", "Riverside Building, County Hall, London", "51.5033, -0.1196", "Book a time; a full turn takes about half an hour."],
        ["2027-05-21", "09:30", 150, "The Natural History Museum", "Cromwell Road, London", "51.4967, -0.1764", "Free to enter; the whale and the dinosaurs are the draw for children."],
        ["2027-05-21", "12:30", 90, "The Victoria and Albert Museum", "Cromwell Road, London", "51.4966, -0.1722", "Free, next door."],
        ["2027-05-21", "14:30", 120, "Hyde Park and Kensington Gardens", "Hyde Park, London", "51.5073, -0.1657", "A long walk, or rowing boats on the Serpentine in summer."],
        ["2027-05-22", "09:30", 90, "Covent Garden", "Covent Garden Piazza, London", "51.5117, -0.1240", "The market hall and street performers, before checking out."],
      ]),
    },
  },
  {
    slug: "three-days-in-barcelona",
    city: "Barcelona",
    country: "Spain",
    title: "Barcelona",
    summary: "Gaudí's buildings, the Gothic Quarter and Montjuïc, at a pace that leaves time to sit.",
    intro:
      "Three days split between Gaudí's Eixample, the old city and the hill of Montjuïc. The Sagrada Família and Park Güell both run on timed tickets, so book those two first and build around them.",
    stayArea: "Eixample, Barcelona",
    airport: "Barcelona (BCN)",
    itinerary: {
      title: "Barcelona",
      startDate: "2027-05-25",
      endDate: "2027-05-28",
      dayStartTime: "09:00",
      travelers: [],
      flights: [],
      lodging: [
        {
          id: "barcelona-stay",
          type: "hotel",
          name: "Your hotel in the Eixample",
          address: "Eixample, Barcelona",
          coordinates: "41.3930, 2.1630",
          checkIn: "2027-05-25",
          checkOut: "2027-05-28",
          notes: "Between the Gaudí houses and the old city, on wide, flat streets. Your own itinerary names the property and the booking reference.",
        },
      ],
      activities: stops("barcelona", [
        ["2027-05-25", "09:00", 120, "The Sagrada Família", "Carrer de Mallorca 401, Barcelona", "41.4036, 2.1744", "Timed tickets only, and they sell out; book this first."],
        ["2027-05-25", "12:00", 75, "Casa Batlló", "Passeig de Gràcia 43, Barcelona", "41.3916, 2.1649", "Ticketed, with an audio guide."],
        ["2027-05-25", "14:00", 75, "Casa Milà (La Pedrera)", "Passeig de Gràcia 92, Barcelona", "41.3954, 2.1619", "A short walk up the same avenue; the roof terrace is the highlight."],
        ["2027-05-26", "09:30", 120, "Park Güell", "Carrer d'Olot, Barcelona", "41.4145, 2.1527", "Timed entry to the monumental area. Uphill — a taxi or bus saves the climb."],
        ["2027-05-26", "13:00", 90, "Barcelona Cathedral and the Gothic Quarter", "Pla de la Seu, Barcelona", "41.3840, 2.1762", "Narrow medieval lanes around the cathedral."],
        ["2027-05-26", "15:00", 60, "La Boqueria market", "La Rambla 91, Barcelona", "41.3817, 2.1716", "The covered market off La Rambla; quietest in the morning or mid-afternoon."],
        ["2027-05-26", "16:30", 90, "The Picasso Museum", "Carrer de Montcada 15, Barcelona", "41.3852, 2.1810", "In the El Born medieval palaces; book a time."],
        ["2027-05-27", "10:00", 120, "Montjuïc Castle and the cable car", "Carretera de Montjuïc 66, Barcelona", "41.3634, 2.1660", "The cable car up from the harbour side, and the view over the port."],
        ["2027-05-27", "13:30", 90, "Poble Espanyol or the National Art Museum of Catalonia", "Palau Nacional, Parc de Montjuïc, Barcelona", "41.3685, 2.1534", "Both on the hill; the museum steps give the best view over the city."],
        ["2027-05-27", "16:30", 90, "Ciutadella Park", "Passeig de Picasso 21, Barcelona", "41.3881, 2.1873", "Shade, the cascade fountain and a boating lake."],
        ["2027-05-28", "09:30", 90, "Passeig de Gràcia, and a last walk", "Passeig de Gràcia, Barcelona", "41.3917, 2.1650", "An easy morning before checking out."],
      ]),
    },
  },
];

const londonFamilyBase = SAMPLE_ITINERARIES.find((sample) => sample.slug === "four-days-in-london")!;

// A shorter, deliberately slower version of the existing public London route.
SAMPLE_ITINERARIES.push({
  slug: "three-day-london-family-itinerary",
  city: "London",
  country: "United Kingdom",
  title: "London with children",
  summary: "Royal parks, the river and the dinosaurs, with one main stop each morning.",
  intro: "A family-friendly pace with a break for lunch each day. Adapt the stops to the children’s ages and check museum ticketing before the trip.",
  stayArea: londonFamilyBase.stayArea,
  airport: londonFamilyBase.airport,
  itinerary: {
    ...londonFamilyBase.itinerary,
    title: "London with children",
    endDate: "2027-05-21",
    lodging: londonFamilyBase.itinerary.lodging.map((stay) => ({ ...stay, checkOut: "2027-05-21" })),
    activities: [
      ...londonFamilyBase.itinerary.activities.filter((stop) =>
        ["The Houses of Parliament and Big Ben", "St James's Park to Buckingham Palace", "Tower Bridge", "The London Eye"].includes(stop.name)),
      ...londonFamilyBase.itinerary.activities.filter((stop) =>
        ["The Natural History Museum", "Hyde Park and Kensington Gardens"].includes(stop.name))
        .map((stop) => ({ ...stop, date: "2027-05-20" })),
    ].map((stop) => stop.name === "The London Eye" ? { ...stop, date: "2027-05-19", startTime: "15:00" } : stop),
  },
});

// Short city trips and multi-city rail holidays. Suggested times are not bookings.
const parisBase = SAMPLE_ITINERARIES.find((sample) => sample.slug === "four-days-in-paris")!;
SAMPLE_ITINERARIES.push({
  slug: "three-days-in-paris", city: "Paris", country: "France", title: "3 days in Paris",
  summary: "A first visit to Paris with the historic center, the Louvre, the Eiffel Tower and Montmartre.",
  intro: "A three-day city break using the Métro and short walks. Keep one major ticketed attraction per morning and leave room for cafés, gardens and a slower afternoon.",
  stayArea: "Le Marais, Paris", airport: "Paris (CDG)",
  sources: [{ label: "Paris tourist office – short visits", href: "https://parisjetaime.com/eng/discover-paris/paris-in-1-2-or-3-days-i126" }],
  itinerary: { ...parisBase.itinerary, title: "3 days in Paris", endDate: "2027-05-13",
    lodging: parisBase.itinerary.lodging.map(stay => ({ ...stay, checkOut: "2027-05-13" })),
    activities: stops("paris-short", [
      ["2027-05-11", "09:30", 90, "Notre-Dame and Île de la Cité", "Parvis Notre-Dame, Paris", "48.8530, 2.3499", "Start on the island and walk along the Seine."],
      ["2027-05-11", "13:30", 120, "Latin Quarter and Luxembourg Gardens", "Jardin du Luxembourg, Paris", "48.8462, 2.3372", "An unhurried afternoon across the river."],
      ["2027-05-12", "09:00", 180, "Louvre Museum", "Rue de Rivoli, Paris", "48.8606, 2.3376", "Choose a few galleries and check timed entry before travelling."],
      ["2027-05-12", "14:00", 90, "Tuileries Garden", "Jardin des Tuileries, Paris", "48.8635, 2.3275", "A walk through the gardens toward Place de la Concorde."],
      ["2027-05-12", "16:30", 120, "Eiffel Tower and Champ de Mars", "Champ de Mars, Paris", "48.8584, 2.2945", "Reserve a tower visit if wanted, or enjoy the park and views."],
      ["2027-05-13", "09:00", 150, "Montmartre", "Place du Tertre, Paris", "48.8865, 2.3408", "A morning exploring the hill, with time to return for your bags."],
    ]),
  },
});

SAMPLE_ITINERARIES.push({
  slug: "seven-days-in-italy", city: "Rome, Florence & Venice", country: "Italy", title: "7 days in Italy by train",
  summary: "Ancient Rome, Florence’s Renaissance streets and the canals of Venice in one easy-to-customize week.",
  intro: "Spend two nights in each city and travel between them by train. Choose accommodation near the center, leave time for travel on transfer days, and reserve only the tickets you want.",
  stayArea: "Rome historic center", stayAreas: ["Rome historic center", "Florence historic center", "Venice Santa Lucia"], airport: "Rome (FCO)",
  sources: [{ label: "Italy tourist office – travelling by train", href: "https://www.italia.it/en/italy/practical-information/how-to-travel-around-italy" }, { label: "Florence city break", href: "https://www.italia.it/en/tuscany/florence/things-to-do/florence-weekend-breaks" }],
  itinerary: { title: "7 days in Italy by train", startDate: "2027-06-01", endDate: "2027-06-07", dayStartTime: "09:00", travelers: [], flights: [], lodging: [
    { id: "italy-rome", type: "hotel", name: "Your hotel in Rome", address: "Rome historic center", coordinates: "41.8992, 12.4731", checkIn: "2027-06-01", checkOut: "2027-06-03" },
    { id: "italy-florence", type: "hotel", name: "Your hotel in Florence", address: "Florence historic center", coordinates: "43.7731, 11.2560", checkIn: "2027-06-03", checkOut: "2027-06-05" },
    { id: "italy-venice", type: "hotel", name: "Your hotel in Venice", address: "Venice Santa Lucia area", coordinates: "45.4411, 12.3212", checkIn: "2027-06-05", checkOut: "2027-06-07" },
  ], activities: stops("italy-week", [
    ["2027-06-01", "14:00", 90, "Piazza Navona and the Pantheon area", "Piazza Navona, Rome", "41.8992, 12.4731", "An easy first afternoon after arrival."],
    ["2027-06-02", "09:00", 180, "Colosseum and Roman Forum", "Piazza del Colosseo, Rome", "41.8902, 12.4922", "Choose a timed ticket and allow time to walk the archaeological area."],
    ["2027-06-02", "15:00", 120, "Trastevere and the Tiber", "Ponte Sisto, Rome", "41.8925, 12.4707", "Walk across to Trastevere and along the river. Nothing to book."],
    ["2027-06-03", "09:00", 180, "Travel to Florence", "Rome Termini station", "41.9010, 12.5018", "Allow time for checkout, a train you choose and the transfer to your hotel."],
    ["2027-06-03", "15:00", 120, "Piazza del Duomo", "Piazza del Duomo, Florence", "43.7731, 11.2560", "Explore the cathedral square and nearby historic streets."],
    ["2027-06-04", "09:30", 150, "Uffizi Gallery", "Piazzale degli Uffizi, Florence", "43.7677, 11.2553", "Choose a timed reservation or swap for a relaxed walk."],
    ["2027-06-04", "15:00", 120, "Ponte Vecchio and the Oltrarno", "Ponte Vecchio, Florence", "43.7680, 11.2531", "Explore the streets across the Arno."],
    ["2027-06-05", "09:00", 240, "Travel to Venice", "Florence Santa Maria Novella station", "43.7765, 11.2470", "Plan a train to Venezia Santa Lucia, then travel to your accommodation."],
    ["2027-06-05", "15:30", 120, "Rialto Bridge and Grand Canal", "Ponte di Rialto, Venice", "45.4380, 12.3359", "Explore the canal-side streets on foot."],
    ["2027-06-06", "09:30", 150, "St Mark’s Square", "Piazza San Marco, Venice", "45.4340, 12.3385", "Choose the Doge’s Palace or basilica if you wish to reserve a visit."],
    ["2027-06-06", "15:00", 120, "Cannaregio and the quieter canals", "Fondamenta della Misericordia, Venice", "45.4446, 12.3340", "A quieter neighborhood walk along the canals, away from the main squares."],
    ["2027-06-07", "09:00", 90, "Last canal walk", "Fondamenta di Cannaregio, Venice", "45.4439, 12.3226", "Leave ample time for checkout and the onward airport or rail connection."],
  ]) },
});

SAMPLE_ITINERARIES.push({
  slug: "five-days-in-switzerland", city: "Lucerne & Interlaken", country: "Switzerland", title: "5 days in Switzerland by train",
  summary: "Lake Lucerne, a scenic rail journey, Interlaken and the Lauterbrunnen valley with four nights in two bases.",
  intro: "Start from Zurich, spend two nights in Lucerne and two in Interlaken, then return to Zurich. Build flexibility into the mountain days for weather and seasonal transport.",
  stayArea: "Lucerne old town", stayAreas: ["Lucerne old town", "Interlaken"], airport: "Zurich (ZRH)",
  sources: [{ label: "Switzerland Tourism – Lucerne to Interlaken by train", href: "https://www.myswitzerland.com/en-ca/experiences/luzern-interlaken-express/" }, { label: "Switzerland Tourism – day trips from Interlaken", href: "https://www.myswitzerland.com/en-us/experiences/experience-tour/day-discoveries/day-discoveries-from-interlaken/" }],
  itinerary: { title: "5 days in Switzerland by train", startDate: "2027-06-08", endDate: "2027-06-12", dayStartTime: "09:00", travelers: [], flights: [], lodging: [
    { id: "swiss-lucerne", type: "hotel", name: "Your hotel in Lucerne", address: "Lucerne old town", coordinates: "47.0515, 8.3065", checkIn: "2027-06-08", checkOut: "2027-06-10" },
    { id: "swiss-interlaken", type: "hotel", name: "Your hotel in Interlaken", address: "Interlaken", coordinates: "46.6863, 7.8632", checkIn: "2027-06-10", checkOut: "2027-06-12" },
  ], activities: stops("swiss-five", [
    ["2027-06-08", "12:00", 180, "Arrive and travel to Lucerne", "Zurich Airport", "47.4581, 8.5555", "Choose a train matching your arrival and check into your accommodation."],
    ["2027-06-08", "16:00", 90, "Chapel Bridge and the old town", "Kapellbrücke, Lucerne", "47.0516, 8.3073", "A lakeside introduction to the city."],
    ["2027-06-09", "09:00", 240, "Lake Lucerne excursion", "Lucerne boat landing", "47.0506, 8.3117", "Choose a lake cruise or shore walk depending on the weather and timetable."],
    ["2027-06-09", "15:00", 90, "Lion Monument and city stroll", "Denkmalstrasse, Lucerne", "47.0583, 8.3107", "A compact afternoon within the city."],
    ["2027-06-10", "09:30", 240, "Lucerne–Interlaken scenic rail journey", "Lucerne railway station", "47.0503, 8.3104", "Allow time for checkout, the train and arrival at your hotel."],
    ["2027-06-10", "15:00", 120, "Höhematte and the Aare", "Höheweg, Interlaken", "46.6866, 7.8586", "An easy walk with mountain views when skies are clear."],
    ["2027-06-11", "09:00", 240, "Lauterbrunnen valley", "Lauterbrunnen railway station", "46.5997, 7.9086", "Travel by regional train and choose a valley walk appropriate to the conditions."],
    ["2027-06-11", "15:00", 120, "Interlaken lakeside afternoon", "Bönigen, Lake Brienz", "46.6876, 7.8931", "A flexible lakeside stop or return to town."],
    ["2027-06-12", "09:00", 240, "Return toward Zurich", "Interlaken Ost station", "46.6905, 7.8698", "Select the connection that leaves sufficient time before your onward flight or train."],
  ]) },
});

export function sampleBySlug(slug: string): SampleItinerary | undefined {
  return SAMPLE_ITINERARIES.find((sample) => sample.slug === slug);
}

const DAY = 86_400_000;
const shiftDate = (iso: string | undefined, days: number) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
};


function weekdayUtc(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

function isLastSunday(iso: string): boolean {
  if (weekdayUtc(iso) !== 0) return false;
  const next = new Date(Date.parse(`${iso}T00:00:00Z`) + 7 * DAY);
  return next.getUTCMonth() !== new Date(`${iso}T00:00:00Z`).getUTCMonth();
}

/** Vatican Museums are closed on Sundays, except the last Sunday of the month. */
function moveVaticanOffClosedSunday(itinerary: Itinerary): Itinerary {
  const vatican = itinerary.activities.find((stop) => /vatican museums/i.test(stop.name) && stop.date);
  if (!vatican?.date || weekdayUtc(vatican.date) !== 0 || isLastSunday(vatican.date)) return itinerary;
  const dates = [...new Set(itinerary.activities.map((stop) => stop.date).filter(Boolean))].sort();
  const swap = dates.find((date) => date !== vatican.date && weekdayUtc(date) !== 0 && !itinerary.activities.some((stop) => stop.date === date && /vatican museums/i.test(stop.name)));
  if (!swap) return itinerary;
  const from = vatican.date;
  return {
    ...itinerary,
    activities: itinerary.activities.map((stop) => {
      if (stop.date === from) return { ...stop, date: swap };
      if (stop.date === swap) return { ...stop, date: from };
      return stop;
    }),
  };
}

/**
 * The trip moved so it starts on `startDate`, every day, stay and stop with it.
 * Pure, so the copy can be tested without a browser.
 */
export function shiftItinerary(itinerary: Itinerary, startDate: string): Itinerary {
  if (!itinerary.startDate) return itinerary;
  const days = Math.round((Date.parse(`${startDate}T00:00:00Z`) - Date.parse(`${itinerary.startDate}T00:00:00Z`)) / DAY);
  if (!Number.isFinite(days)) return itinerary;
  const moved = {
    ...itinerary,
    startDate: shiftDate(itinerary.startDate, days) ?? itinerary.startDate,
    endDate: shiftDate(itinerary.endDate, days) ?? itinerary.endDate,
    lodging: itinerary.lodging.map((stay) => ({ ...stay, checkIn: shiftDate(stay.checkIn, days) ?? stay.checkIn, checkOut: shiftDate(stay.checkOut, days) ?? stay.checkOut })),
    activities: itinerary.activities.map((stop) => ({ ...stop, date: shiftDate(stop.date, days) ?? stop.date })),
    flights: itinerary.flights.map((flight) => ({ ...flight, date: shiftDate(flight.date, days) ?? flight.date, arriveDate: shiftDate(flight.arriveDate, days) })),
  };
  return moveVaticanOffClosedSunday(moved);
}

/** Keep the template's daily arrangement while the traveller chooses dates. */
export function undatedSample(itinerary: Itinerary): Itinerary {
  return {
    ...itinerary,
    startDate: "",
    endDate: "",
    pendingSampleDates: {
      start: itinerary.startDate,
      end: itinerary.endDate,
      stopIds: itinerary.activities.map(({ id }) => id),
      stayIds: itinerary.lodging.map(({ id }) => id),
      flightIds: itinerary.flights.map(({ id }) => id),
    },
  };
}

export function applySampleDates(itinerary: Itinerary, startDate: string): Itinerary {
  const sample = itinerary.pendingSampleDates;
  if (!sample || !startDate) return itinerary;
  const shifted = shiftItinerary({
    ...itinerary,
    startDate: sample.start,
    endDate: sample.end,
    activities: itinerary.activities.filter((stop) => sample.stopIds.includes(stop.id)),
    lodging: itinerary.lodging.filter((stay) => sample.stayIds.includes(stay.id)),
    flights: itinerary.flights.filter((flight) => sample.flightIds.includes(flight.id)),
  }, startDate);
  // Bookings imported while dates were undecided already have real dates.
  const stops = new Map(shifted.activities.map((stop) => [stop.id, stop]));
  const stays = new Map(shifted.lodging.map((stay) => [stay.id, stay]));
  const flights = new Map(shifted.flights.map((flight) => [flight.id, flight]));
  return {
    ...itinerary,
    startDate: shifted.startDate,
    endDate: shifted.endDate,
    pendingSampleDates: undefined,
    activities: itinerary.activities.map((stop) => stops.get(stop.id) ?? stop),
    lodging: itinerary.lodging.map((stay) => stays.get(stay.id) ?? stay),
    flights: itinerary.flights.map((flight) => flights.get(flight.id) ?? flight),
  };
}
