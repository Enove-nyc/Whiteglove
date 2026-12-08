import { emptyItinerary, type Itinerary } from "@/data/itinerary";

/** A fake two-traveler Rome trip for the native trip API tests. Not real people or bookings. */
export function fakeTrip(over: Partial<Itinerary> = {}): Itinerary {
  return {
    ...emptyItinerary(),
    title: "Test family — Rome",
    startDate: "2027-03-01",
    endDate: "2027-03-04",
    travelers: [
      { id: "t1", name: "Sarah Testperson", email: "sarah@example.test", phone: "+1 555 0100", notes: "private", kind: "adult" },
      { id: "t2", name: "Dan Testperson", kind: "child" },
      { id: "t3", name: "Viewer Only", traveling: false },
    ],
    flights: [
      { id: "f1", airline: "Delta", flightNo: "DL 182", from: "jfk", to: "fco", date: "2027-03-01", departTime: "17:30", arriveTime: "07:45", arriveDate: "2027-03-02", confirmation: "TESTAB", bookedOnSite: true },
    ],
    lodging: [
      { id: "l1", type: "hotel", name: "Hotel Test Roma", address: "Via Finta 1, Rome", coordinates: "41.9000, 12.4900", phone: "+39 06 000000", checkIn: "2027-03-02", checkOut: "2027-03-04", confirmation: "H-123" },
    ],
    activities: [
      { id: "a1", name: "Colosseum", coordinates: "41.8902, 12.4922", date: "2027-03-03", startTime: "09:00", durationMins: 120, href: "https://example.test/tickets" },
      { id: "a2", name: "No coordinates walk", address: "Somewhere", date: "2027-03-03", startTime: "14:00", href: "javascript:alert(1)" },
    ],
    ...over,
  };
}

