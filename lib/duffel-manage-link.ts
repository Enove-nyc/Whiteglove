import { bookingSignature, equalBookingValue } from "@/lib/private-booking";

const ORDER_ID = /^ord_[A-Za-z0-9]{8,64}$/;
const LINK_SECONDS = 400 * 24 * 60 * 60;

export async function createFlightManageLink(origin: string, orderId: string, mode: "live" | "test") {
  if (!ORDER_ID.test(orderId)) return undefined;
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  const payload = [mode, orderId, expires].join(".");
  const signature = await bookingSignature("flight-manage:" + payload);
  return signature ? new URL("/private-booking/manage?booking=" + payload + "." + signature, origin).href : undefined;
}

export function flightManageAccessPath(token: unknown) {
  if (typeof token !== "string" || !/^(live|test)\.ord_[A-Za-z0-9]{8,64}\.\d{10}\.[a-f0-9]{64}$/.test(token)) return null;
  return "/private-booking/manage?booking=" + token;
}

export async function verifyFlightManageToken(token: unknown, mode: "live" | "test") {
  if (typeof token !== "string" || token.length > 160) return null;
  const [tokenMode, orderId, expires, signature, extra] = token.split(".");
  if (extra !== undefined || tokenMode !== mode || !ORDER_ID.test(orderId ?? "") ||
      !/^\d{10}$/.test(expires ?? "") || Number(expires) <= Date.now() / 1000 ||
      !/^[a-f0-9]{64}$/.test(signature ?? "")) return null;
  const expected = await bookingSignature("flight-manage:" + [tokenMode, orderId, expires].join("."));
  return expected && equalBookingValue(signature, expected) ? orderId : null;
}
