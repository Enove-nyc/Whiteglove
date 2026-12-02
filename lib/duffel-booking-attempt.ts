/** Reserve one offer before contacting the supplier. A failed or ambiguous
 * supplier response must never cause a second purchase to be sent. */
export async function claimFlightBooking(offerId: string): Promise<"claimed" | "duplicate" | "unavailable"> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return "unavailable";
  try {
    const response = await fetch(url.replace(/\/$/, ""), {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["SET", "white-glove:duffel:attempt:" + offerId, "submitted", "NX", "EX", 7 * 86400]),
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return "unavailable";
    const result = await response.json();
    return result.result === "OK" ? "claimed" : result.result === null ? "duplicate" : "unavailable";
  } catch { return "unavailable"; }
}
