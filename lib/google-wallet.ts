import type { Itinerary, ItinActivity, ItinFlight, ItinLodging } from "@/data/itinerary";

export type WalletLang = "en" | "es" | "he";
export type WalletItemType = "flight" | "lodging" | "activity";

type WalletConfig = {
  issuerId: string;
  serviceAccountEmail: string;
  privateKey: string;
};

let cachedRawEnv: string | undefined;
let cachedWalletConfig: WalletConfig | null = null;
let cachedKeyPem = "";
let cachedKey: CryptoKey | null = null;
const UTF8 = new TextEncoder();
const STATIC_JWT_HEADER = "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9";

function parseConfig(): Record<string, unknown> | null {
  const raw = process.env.WGI_CONFIG;
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function walletBlock(config: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!config) return null;
  const block = config.WALLET;
  if (block && typeof block === "object" && !Array.isArray(block)) return block as Record<string, unknown>;
  if (typeof block === "string") {
    try {
      const parsed = JSON.parse(block) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function readWalletConfig(): WalletConfig | null {
  const raw = process.env.WGI_CONFIG;
  if (raw === cachedRawEnv) return cachedWalletConfig;
  cachedRawEnv = raw;
  const block = walletBlock(parseConfig());
  if (!block) { cachedWalletConfig = null; return null; }
  const issuerId = typeof block.issuerId === "string" ? block.issuerId.trim() : "";
  const emailRaw = typeof block.client_email === "string" ? block.client_email : typeof block.serviceAccountEmail === "string" ? block.serviceAccountEmail : "";
  const serviceAccountEmail = emailRaw.trim();
  const keyRaw = typeof block.private_key === "string" ? block.private_key : typeof block.privateKey === "string" ? block.privateKey : "";
  const privateKey = keyRaw.replace(/\\n/g, "\n").trim();
  if (!issuerId || !serviceAccountEmail || !privateKey.includes("PRIVATE KEY")) { cachedWalletConfig = null; return null; }
  cachedWalletConfig = { issuerId, serviceAccountEmail, privateKey };
  return cachedWalletConfig;
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem.replace(/-----BEGIN [^-]+-----/g, "").replace(/-----END [^-]+-----/g, "").replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function signingKey(pem: string): Promise<CryptoKey> {
  if (cachedKey && cachedKeyPem === pem) return cachedKey;
  cachedKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(pem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  cachedKeyPem = pem;
  return cachedKey;
}

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlJson(value: unknown): string {
  return b64url(UTF8.encode(JSON.stringify(value)));
}

export async function signSaveJwt(claims: Record<string, unknown>, privateKey: string): Promise<string> {
  const payload = b64urlJson(claims);
  const input = STATIC_JWT_HEADER + "." + payload;
  const key = await signingKey(privateKey);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, UTF8.encode(input)));
  return input + "." + b64url(signature);
}

function localized(en: string, es: string, he: string) {
  return {
    defaultValue: { language: "en-US", value: en },
    translatedValues: [
      { language: "es", value: es },
      { language: "he", value: he },
    ],
  };
}

function airportCode(value: string): string {
  const match = /\(([A-Z]{3})\)/.exec(value) || /^([A-Z]{3})$/.exec(value.trim());
  return match ? match[1] : "";
}

function safeId(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64) || "item";
}

function flightSimple(flight: ItinFlight): boolean {
  return Boolean(flight.flightNo?.trim() && airportCode(flight.from) && airportCode(flight.to) && flight.date);
}

export function buildWalletPayload(itin: Itinerary, type: WalletItemType, itemId: string, issuerId: string, tripUrl: string): Record<string, unknown> | null {
  const suffix = safeId(type + "." + itemId);
  if (type === "flight") {
    const flight = (itin.flights || []).find((item) => item.id === itemId);
    if (!flight) return null;
    const title = [flight.airline, flight.flightNo].filter(Boolean).join(" ") || (flight.from + " → " + flight.to);
    const when = [flight.date, flight.departTime].filter(Boolean).join(" ");
    const confirmation = flight.confirmation?.trim() || "";
    if (flightSimple(flight)) {
      const classId = issuerId + ".flight_" + safeId(itemId);
      return {
        flightClasses: [{
          id: classId,
          issuerName: "White Glove Itineraries",
          reviewStatus: "UNDER_REVIEW",
          flightHeader: {
            carrier: { carrierIataCode: (flight.airline || "XX").slice(0, 2).toUpperCase() },
            flightNumber: String(flight.flightNo).replace(/\D/g, "") || String(flight.flightNo),
          },
          origin: { airportIataCode: airportCode(flight.from) },
          destination: { airportIataCode: airportCode(flight.to) },
          localScheduledDepartureDateTime: `${flight.date}T${flight.departTime && /^\d{2}:\d{2}$/.test(flight.departTime) ? flight.departTime : "00:00"}:00`,
        }],
        flightObjects: [{
          id: issuerId + "." + suffix,
          classId,
          state: "ACTIVE",
          passengerName: "Traveler",
          reservationInfo: confirmation ? { confirmationCode: confirmation } : undefined,
          linksModuleData: { uris: [{ uri: tripUrl, description: "White Glove Itineraries" }] },
        }],
      };
    }
    return genericPass(issuerId, suffix, title, when, confirmation, tripUrl, "Flight", "Vuelo", "טיסה");
  }
  if (type === "lodging") {
    const stay = (itin.lodging || []).find((item) => item.id === itemId);
    if (!stay) return null;
    const when = [stay.checkIn, stay.checkInTime || "", stay.checkOut ? "→ " + stay.checkOut : ""].filter(Boolean).join(" ");
    return genericPass(issuerId, suffix, stay.name || "Stay", when, stay.confirmation?.trim() || "", tripUrl, "Hotel stay", "Estancia", "שהייה");
  }
  const activity = (itin.activities || []).find((item) => item.id === itemId);
  if (!activity) return null;
  const when = [activity.date, activity.startTime || ""].filter(Boolean).join(" ");
  return genericPass(issuerId, suffix, activity.name, when, "", tripUrl, "Activity", "Actividad", "פעילות");
}

function genericPass(issuerId: string, suffix: string, header: string, when: string, confirmation: string, tripUrl: string, en: string, es: string, he: string) {
  const classId = issuerId + ".generic_wgi";
  const details = [when, confirmation ? "Confirmation " + confirmation : ""].filter(Boolean).join(" · ");
  return {
    genericClasses: [{
      id: classId,
      multipleDevicesAndHoldersAllowedStatus: "MULTIPLE_HOLDERS",
    }],
    genericObjects: [{
      id: issuerId + "." + suffix,
      classId,
      state: "ACTIVE",
      cardTitle: localized("White Glove Itineraries", "White Glove Itineraries", "White Glove Itineraries"),
      header: localized(header, header, header),
      subheader: localized(en, es, he),
      textModulesData: details ? [{ id: "details", header: "Details", body: details, localizedHeader: localized("Details", "Detalles", "פרטים") }] : [],
      linksModuleData: { uris: [{ uri: tripUrl, description: "White Glove Itineraries" }] },
    }],
  };
}

export async function walletSaveUrl(itin: Itinerary, type: WalletItemType, itemId: string, origin: string, tripPath: string): Promise<string | null> {
  const config = readWalletConfig();
  if (!config) return null;
  const payload = buildWalletPayload(itin, type, itemId, config.issuerId, origin + tripPath);
  if (!payload) return null;
  const jwt = await signSaveJwt({
    iss: config.serviceAccountEmail,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(Date.now() / 1000),
    origins: [origin],
    payload,
  }, config.privateKey);
  return "https://pay.google.com/gp/v/save/" + jwt;
}

export type { ItinActivity, ItinFlight, ItinLodging };
