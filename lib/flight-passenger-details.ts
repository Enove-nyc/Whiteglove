export const FLIGHT_EXTRA_FIELDS = {
  terminal: "Departure terminal",
  gate: "Departure gate",
  arrivalTerminal: "Arrival terminal",
  baggageBelt: "Baggage belt",
  operatedBy: "Operated by",
  checkIn: "Check-in instructions",
} as const;
export type FlightExtraField = keyof typeof FLIGHT_EXTRA_FIELDS;

export type FlightPassengerDetails = {
  name: string;
  seat: string;
  carryOn: string;
  checkedBags: string;
};

export function flightPassengerRows(value: unknown): FlightPassengerDetails[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 60).map(row => ({
    name: typeof row?.name === "string" ? row.name.slice(0, 160) : "",
    seat: typeof row?.seat === "string" ? row.seat.slice(0, 80) : "",
    carryOn: typeof row?.carryOn === "string" ? row.carryOn.slice(0, 160) : "",
    checkedBags: typeof row?.checkedBags === "string" ? row.checkedBags.slice(0, 160) : "",
  }));
}
