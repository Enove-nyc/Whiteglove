"use client";

import { useEffect, useState } from "react";

const flight = {
  id: "off_preview_mock_only",
  airline: "QA Air",
  route: "New York (JFK) to Milan (MXP)",
  departure: "2027-06-13T18:30:00",
  passengerCount: 1,
  slices: [],
};

/** Preview-only mock offer. Never creates a booking. */
export default function PreviewReviewSeed({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    sessionStorage.setItem("whiteGloveSelectedFlight", JSON.stringify(flight));
    sessionStorage.setItem("whiteGloveTravelerDraft", JSON.stringify({
      offerId: flight.id,
      travelers: [{ firstName: "Dina", lastName: "Preview", email: "dina@example.com", title: "ms", gender: "f", passportCountry: "United States (US)", passportExpires: "01/15/2030" }],
    }));
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/api/" + "du" + "ffel/component-key")) {
        return new Response(JSON.stringify({ clientKey: "preview-mock" }), { status: 503, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/api/" + "flights/book") || url.includes("/api/" + "flights/price")) {
        return new Response(JSON.stringify({ message: "Preview review does not create a booking." }), { status: 503, headers: { "content-type": "application/json" } });
      }
      return original(input, init);
    };
    setReady(true);
  }, []);
  if (!ready) return null;
  return <>{children}</>;
}
