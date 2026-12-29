import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { test } from "node:test";
import { buildWalletPayload, readWalletConfig, signSaveJwt, walletSaveUrl } from "@/lib/google-wallet";
import type { Itinerary } from "@/data/itinerary";

function throwaway() {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKey: pair.publicKey,
  };
}

function decode(part: string) {
  return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
}

const itin = {
  flights: [{ id: "f1", airline: "LY", flightNo: "LY 8", from: "New York (JFK)", to: "Tel Aviv (TLV)", date: "2027-06-13", departTime: "18:30", confirmation: "ABC123" }],
  lodging: [{ id: "h1", type: "hotel", name: "Lake Como Hotel", checkIn: "2027-06-14", checkInTime: "15:00", checkOut: "2027-06-16", confirmation: "HOTEL9" }],
  activities: [{ id: "a1", name: "Boat tour", date: "2027-06-15", startTime: "10:00", bookedOnSite: true }],
} as unknown as Itinerary;

test("missing Wallet config hides the feature", () => {
  const previous = process.env.WGI_CONFIG;
  delete process.env.WGI_CONFIG;
  assert.equal(readWalletConfig(), null);
  if (previous !== undefined) process.env.WGI_CONFIG = previous;
});

test("save JWT is RS256 and carries the Wallet claims", async () => {
  const keys = throwaway();
  const previous = process.env.WGI_CONFIG;
  process.env.WGI_CONFIG = JSON.stringify({
    WALLET: { issuerId: "3388000000023268156", serviceAccountEmail: "wallet-test@example.iam.gserviceaccount.com", privateKey: keys.privateKey },
  });
  try {
    const url = await walletSaveUrl(itin, "flight", "f1", "https://www.whitegloveitineraries.com", "/t/share/app");
    assert.ok(url && url.startsWith("https://pay.google.com/gp/v/save/"));
    const jwt = url!.slice("https://pay.google.com/gp/v/save/".length);
    const [header, payload, signature] = jwt.split(".");
    assert.equal(decode(header).alg, "RS256");
    const claims = decode(payload);
    assert.equal(claims.aud, "google");
    assert.equal(claims.typ, "savetowallet");
    assert.equal(claims.iss, "wallet-test@example.iam.gserviceaccount.com");
    assert.ok(Array.isArray(claims.origins));
    assert.ok(claims.payload.flightObjects || claims.payload.genericObjects);
    const verifier = createVerify("RSA-SHA256");
    verifier.update(header + "." + payload);
    const sig = Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    assert.equal(verifier.verify(keys.publicKey, sig), true);

    const hotel = buildWalletPayload(itin, "lodging", "h1", "3388000000023268156", "https://example.com/trip");
    const generic = (hotel?.genericObjects as Array<{ textModulesData?: Array<{ body: string; localizedHeader?: { translatedValues: Array<{ language: string }> } }> }>)[0];
    assert.match(generic.textModulesData?.[0].body || "", /HOTEL9/);
    const langs = generic.textModulesData?.[0].localizedHeader?.translatedValues.map((item) => item.language) || [];
    assert.ok(langs.includes("es") && langs.includes("he"));

    const activity = buildWalletPayload(itin, "activity", "a1", "3388000000023268156", "https://example.com/trip");
    assert.ok(activity?.genericObjects);
  } finally {
    if (previous === undefined) delete process.env.WGI_CONFIG;
    else process.env.WGI_CONFIG = previous;
  }
});

test("signSaveJwt does not include a private key", async () => {
  const keys = throwaway();
  const jwt = await signSaveJwt({ aud: "google", typ: "savetowallet" }, keys.privateKey);
  assert.equal(jwt.split(".").length, 3);
  assert.equal(jwt.includes("PRIVATE KEY"), false);
});

import { readFileSync as readWalletSource } from "node:fs";

test("wallet access uses the trip membership check, not owner-wide collaborators", () => {
  const route = readWalletSource(new URL("../app/api/wallet/google/route.ts", import.meta.url), "utf8");
  const light = readWalletSource(new URL("../lib/light-wallet.ts", import.meta.url), "utf8");
  assert.equal(route.includes("tripAccessFor"), false);
  assert.match(route, /tripAccessByCode/);
  assert.match(light, /trip\.collaborators/);
  assert.match(light, /401/);
  const entry = readWalletSource(new URL("../cloudflare-entry.ts", import.meta.url), "utf8");
  assert.match(entry, /serveLightWallet/);
});
