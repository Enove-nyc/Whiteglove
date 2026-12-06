import { NextResponse } from "next/server";
import { sendDuffelEventAlert } from "@/lib/email";
import { bookingStorage } from "@/lib/private-booking-storage";

const events = new Set([
  "order.created",
  "order.creation_failed",
  "order.airline_initiated_change_detected",
  "air.order.changed",
  "air.payment.succeeded",
  "air.payment.failed",
  "order_cancellation.confirmed",
  "stays.booking.created",
  "stays.booking_creation_failed",
  "stays.booking.cancelled",
]);
const MAX_BYTES = 512 * 1024;
const encoder = new TextEncoder();

async function readPayload(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const raw = new Uint8Array(length);
  let start = 0;
  for (const chunk of chunks) {
    raw.set(chunk, start);
    start += chunk.length;
  }
  return raw;
}

async function validSignature(header: string, raw: Uint8Array, secret: string) {
  const fields = header.split(",").map(field => field.trim());
  const timestamp = fields.find(field => field.startsWith("t="))?.slice(2);
  const signature = fields.find(field => field.startsWith("v1="))?.slice(3);
  if (!timestamp || !/^\d{10}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
      !signature || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const prefix = encoder.encode(timestamp + ".");
  const signed = new Uint8Array(prefix.length + raw.length);
  signed.set(prefix);
  signed.set(raw, prefix.length);
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g) ?? [], pair => parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", key, bytes, signed);
}

function providerId(value: unknown) {
  return typeof value === "string" && /^[a-z_]{3,24}_[0-9A-Za-z]{8,64}$/.test(value) ? value : undefined;
}

export async function POST(request: Request) {
  const liveSecret = process.env.DUFFEL_WEBHOOK_SECRET?.trim();
  const testSecret = process.env.DUFFEL_TEST_WEBHOOK_SECRET?.trim();
  if (!liveSecret && !testSecret) return new NextResponse(null, { status: 503 });
  const signature = request.headers.get("x-duffel-signature");
  if (!signature || signature.length > 200) return new NextResponse(null, { status: 401 });
  const raw = await readPayload(request).catch(() => null);
  if (!raw) return new NextResponse(null, { status: 413 });

  const event = await Promise.resolve().then(() => JSON.parse(new TextDecoder().decode(raw))).catch(() => null);
  const secret = event?.live_mode === true ? liveSecret : event?.live_mode === false ? testSecret : undefined;
  if (!secret || !(await validSignature(signature, raw, secret))) return new NextResponse(null, { status: 401 });
  if (!events.has(event.type) || event.live_mode === false) return new NextResponse(null, { status: 204 });

  const id = providerId(event.id);
  if (!id || !id.startsWith("wev_")) return new NextResponse(null, { status: 400 });
  const object = event.data?.object;
  const reference = providerId(object?.order_id) ?? providerId(object?.id) ?? providerId(event.idempotency_key);
  const key = "white-glove:duffel-event-delivered:" + id;

  try {
    if (await bookingStorage<string | null>("GET", key)) return new NextResponse(null, { status: 204 });
    const sent = await sendDuffelEventAlert(id, event.type, reference);
    if (!sent.ok) return new NextResponse(null, { status: 503 });
    await bookingStorage("SET", key, "1", "EX", 7 * 24 * 60 * 60);
    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 503 });
  }
}
