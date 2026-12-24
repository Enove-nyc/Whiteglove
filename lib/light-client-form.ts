/**
 * GET /api/client-form/{shareId}, answered without Next and without lib/account-store.ts.
 *
 * The route's own GET is the source of truth for status codes and bodies.
 * This copy uses the thin account core and the same traveler grant check,
 * and skips the itinerary copies getSharedTraveler builds for the trip page.
 */
import { createDecipheriv, createHash } from "node:crypto";
import { getAccountData, normalizeId, readJson, travelerShareKey, withTrips } from "./account-core";
import { requestTraveler, travelerCodesEnabled } from "./traveler-identity";
import type { TravelerGrant } from "./account-store";

type Person = { id: string; name: string; email?: string; traveling?: boolean; family?: string };
type FormField = { id: string; kind: string; key?: string; label?: string; required: boolean };
type Template = { collection?: { assignments: Record<string, string> }; fields: FormField[]; note?: string; title?: string; updatedAt?: string };
type FormResponse = { travelerId?: string; respondentId?: string; completed?: boolean; sealedAnswers?: string };
type Trip = {
  id: string;
  name?: string;
  client?: string;
  advisor?: string;
  shareId?: string;
  travelerShares?: Record<string, string>;
  formTemplate?: Template;
  formResponses?: FormResponse[];
  itinerary: { travelers?: Person[]; travelerName?: string };
};

const NO_STORE = { "Cache-Control": "private, no-store" };

function reply(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { ...NO_STORE, ...extra } });
}

function participantsOf(itin: Trip["itinerary"]): Person[] {
  if (itin.travelers?.length) return itin.travelers;
  const legacy = itin.travelerName?.trim();
  return legacy ? [{ id: "legacy-traveler", name: legacy }] : [];
}
function travelersOf(itin: Trip["itinerary"]): Person[] {
  return participantsOf(itin).filter((person) => person.traveling !== false);
}
function travelerUnitKey(t: Person): string {
  const family = t.family?.trim().toLowerCase();
  return family ? `family:${family}` : `solo:${t.id}`;
}
function detailsProgress(participants: { id: string; name: string; traveling?: boolean }[], responses: FormResponse[]) {
  const complete = new Set(responses.filter((r) => r.travelerId && r.completed).map((r) => r.travelerId));
  return participants.filter((p) => p.traveling !== false).map((p) => ({
    id: p.id,
    name: p.name,
    complete: complete.has(p.id),
    status: complete.has(p.id) ? "Complete" as const : responses.some((r) => r.travelerId === p.id) ? "In progress" as const : "Not started" as const,
  }));
}

function openDetails(value: string, scope: string): Record<string, string> {
  const secret = process.env.WHITE_GLOVE_SESSION_SECRET?.trim();
  if (!secret) throw new Error("Private details storage is unavailable");
  const key = createHash("sha256").update("wg-traveler-details-v1:" + secret).digest();
  const bytes = Buffer.from(value, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(scope));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
}

async function sharedTraveler(shareId: string, grant?: TravelerGrant | null) {
  const rec = await readJson<{ ownerEmail: string; tripId: string; travelerId: string; invitedEmail?: string; personal?: boolean }>(travelerShareKey(shareId));
  if (!rec) return null;
  const viewer = "";
  const granted = Boolean(grant && grant.ownerEmail === rec.ownerEmail && grant.tripId === rec.tripId && grant.travelerId === rec.travelerId);
  if (!granted && (!viewer || (rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== rec.invitedEmail))) return null;
  const data = await getAccountData(rec.ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId) as Trip | undefined;
  const traveler = trip?.itinerary.travelers?.find((p) => p.id === rec.travelerId);
  if (!trip || !traveler || trip.travelerShares?.[traveler.id] !== shareId) return null;
  if (!granted && rec.invitedEmail && normalizeId(traveler.email ?? "") !== rec.invitedEmail) return null;
  if (!granted && !rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== normalizeId(traveler.email ?? "")) return null;
  const personal = Boolean(rec.invitedEmail || rec.personal || granted);
  return { ownerEmail: rec.ownerEmail, tripId: rec.tripId, traveler, privateInvite: personal, trip };
}

async function assignedDetails(code: string, grant?: TravelerGrant | null) {
  const invite = await sharedTraveler(code, grant);
  const byCode = Boolean(grant && invite && grant.travelerId === invite.traveler.id);
  if (!invite?.privateInvite || (!byCode && normalizeId(invite.traveler.email ?? "") !== "")) return null;
  const trip = invite.trip;
  const template = trip.formTemplate;
  if (!template?.collection) return null;
  const representative = invite.traveler.id;
  const respondent = participantsOf(trip.itinerary).find((p) => p.id === representative);
  if (!respondent) return null;
  const people = travelersOf(trip.itinerary).filter((p) => template.collection!.assignments[p.id] === representative && (p.id === representative || travelerUnitKey(p) === travelerUnitKey(respondent)));
  if (!people.length) return null;
  const drafts: Record<string, Record<string, string>> = {};
  for (const p of people) {
    const row = (trip.formResponses ?? []).find((r) => r.travelerId === p.id && r.respondentId === representative);
    if (row?.sealedAnswers) drafts[p.id] = openDetails(row.sealedAnswers, `${invite.ownerEmail}:${trip.id}:${p.id}`);
  }
  return {
    template: { fields: template.fields, note: template.note, updatedAt: template.updatedAt },
    tripName: trip.name,
    people: people.map((p) => ({ id: p.id, name: p.name })),
    progress: detailsProgress(people, trip.formResponses ?? []),
    drafts,
  };
}

async function sharedForm(shareId: string) {
  const rec = await readJson<{ ownerEmail: string; tripId: string }>(`white-glove:form-share:${shareId}`);
  if (!rec) return null;
  const data = await getAccountData(rec.ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId) as Trip | undefined;
  if (!trip?.formTemplate || trip.formTemplate.collection) return null;
  return { template: trip.formTemplate, tripName: trip.client || trip.name, advisor: trip.advisor };
}

export async function serveLightClientFormGet(request: Request, shareId: string): Promise<Response> {
  if (request.headers.get("authorization") && travelerCodesEnabled()) {
    const who = await requestTraveler(request, shareId).catch(() => ({ grant: null, failure: undefined }));
    if (who.failure) return reply({ error: who.failure.message }, who.failure.status);
    const assigned = who.grant ? await assignedDetails(shareId, who.grant) : null;
    if (assigned) {
      const { fields, note, updatedAt } = assigned.template;
      return reply(
        {
          template: { fields, ...(note ? { note } : {}), ...(updatedAt ? { updatedAt } : {}) },
          ...(assigned.tripName ? { tripName: assigned.tripName } : {}),
          people: assigned.people.map((p) => ({ id: p.id, name: p.name })),
          ...(assigned.drafts && Object.keys(assigned.drafts).length ? { drafts: assigned.drafts } : {}),
          ...(assigned.progress ? { progress: assigned.progress } : {}),
        },
        200,
        { "Referrer-Policy": "no-referrer" },
      );
    }
  }
  const shared = await sharedForm(shareId);
  if (!shared) return reply({ error: "Not found." }, 404);
  return reply(shared);
}

