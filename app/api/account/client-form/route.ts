import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  accountCookieName,
  configureTravelerDetails, getTravelerDetailsProgress, deleteCollectedDetails, ensureTravelerShare, ensureTripShare,
  ensureFormShare,
  getCurrentAccountData,
  resolveBusinessOwner,
  getFormResponses,
  getFormTemplate,
  getTripItinerary, tripAccessByCode, getSharedTraveler,
  saveFormTemplate,
} from "@/lib/account-store";
import { mayServeCompanionClients } from "@/lib/account-limits";
import { PLAN_LABELS } from "@/lib/account-plans";
import { getPlan } from "@/lib/account-plan-store";
import { sameOrigin } from "@/lib/secure-access";
import { participantsOf } from "@/data/itinerary";
import { sendTravelerDetailsRequest } from "@/lib/email";
import { rateLimit } from "@/lib/rate-limit";
import type { ClientFormTemplate } from "@/data/client-form";
import { EMPTY_TRIP_ID_ERROR, resolveTripParam, tripParamIsEmpty } from "@/lib/trip-id-param";
import { grantOf, webTravelerForDoor } from "@/lib/traveler-identity";

export const dynamic = "force-dynamic";

/**
 * The planner's own side of a client's pre-trip form — building the
 * template, sending its link, and the only place the answers can be read
 * back. ADVISOR STARTER AND UP, the same gate as a proposal or the library.
 */

/** The business a staff login is linked to, or the account itself. */
async function signedInEmail() {
  const cookieStore = await cookies();
  const account = await getCurrentAccountData(cookieStore.get(accountCookieName())?.value);
  if (!account?.email) return null;
  return resolveBusinessOwner(account.email);
}


/** Code-only co-organizer: same door check as the shared editor. Travelers stay refused. */
async function doorCoOrganizer(share: string | null) {
  if (!share) return null;
  const cookieStore = await cookies();
  const door = await webTravelerForDoor(cookieStore, share);
  const grant = door ? grantOf(door) : null;
  const personal = grant ? await getSharedTraveler(share, undefined, grant) : null;
  if (personal?.privateInvite && (personal.traveler.participantRole === "co-organizer" || door?.role === "co-organizer")) {
    return { owner: personal.ownerEmail, tripId: personal.tripId, personal: true, access: { canEdit: true } };
  }
  return null;
}

export async function GET(request: NextRequest) {
  const actor = await signedInEmail();
  const share=request.nextUrl.searchParams.get("share");
  const doorPermission = actor ? null : await doorCoOrganizer(share);
  if (!actor && !doorPermission) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  // ?trip= sent but empty is a caller mistake, not "the open trip".
  if (tripParamIsEmpty(request.nextUrl.searchParams)) return NextResponse.json({ error: EMPTY_TRIP_ID_ERROR }, { status: 400 });
  const wanted = resolveTripParam(request.nextUrl.searchParams.get("trip"));
  const permission=doorPermission ?? (share && actor ? await tripAccessByCode(share,actor) : null);
  if(share&&(!permission?.personal||!permission.access.canEdit||permission.tripId!==wanted||request.nextUrl.searchParams.get("details")!=="1"))return NextResponse.json({error:"Trip unavailable"},{status:404});
  const email=permission?.owner??actor;
  if (!email) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const trip = await getTripItinerary(email, wanted);
  if (!trip || (wanted && trip.tripId !== wanted)) return NextResponse.json({ error: "No trip to build a form for yet." }, { status: 404 });
  if (request.nextUrl.searchParams.get("details")==="1") { if(!wanted || trip.tripId!==wanted) return NextResponse.json({error:"Trip unavailable"},{status:404}); return NextResponse.json(await getTravelerDetailsProgress(email,wanted),{headers:{"Cache-Control":"private, no-store"}}); }
  const [template, responses] = await Promise.all([getFormTemplate(email, trip.tripId), getFormResponses(email, trip.tripId)]);
  return NextResponse.json({ template, responses, tripId: trip.tripId, tripName: trip.tripName || trip.itinerary.title }, {headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "That request did not come from this site." }, { status: 403 });
  }
  const actor = await signedInEmail();
  const body = (await request.json().catch(() => null)) as {action?:string;tripId?:string;template?:ClientFormTemplate;mode?:"individual"|"household";representativeId?:string;travelerId?:string;emailLink?:boolean;share?:string}|null;
  const doorPermission = actor ? null : await doorCoOrganizer(body?.share ?? null);
  if (!actor && !doorPermission) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const tripId=body?.tripId;
  if(!tripId)return NextResponse.json({error:"Which trip?"},{status:400});
  const permission=doorPermission ?? (body.share && actor ? await tripAccessByCode(body.share,actor) : null);
  if(body.share&&(!permission?.personal||!permission.access.canEdit||permission.tripId!==tripId||!["collect","details-link"].includes(body.action??"")))return NextResponse.json({error:"Trip unavailable"},{status:404});
  const email=permission?.owner??actor;
  if (!email) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const target=await getTripItinerary(email,tripId);
  if(!target||target.tripId!==tripId)return NextResponse.json({error:"Trip unavailable"},{status:404});
  if(body.action==="collect"){
    if(body.mode!=="individual"&&body.mode!=="household")return NextResponse.json({error:"Choose who completes the details"},{status:400});
    const template=await configureTravelerDetails(email,tripId,body.mode,body.representativeId);
    return NextResponse.json(template?{ok:true,template}:{error:"Choose travelers and a representative with an email. Existing legacy forms are preserved."},{status:template?200:400});
  }
  if(body.action==="details-link"){
    const gate=await rateLimit(`traveler-details:${email}`,{limit:20,windowSeconds:3600});
    if(!gate.ok)return NextResponse.json({error:"Try again later"},{status:429});
    const person=participantsOf(target.itinerary).find(p=>p.id===body.travelerId);
    const template=await getFormTemplate(email,tripId);
    if(!person?.email || !Object.values(template?.collection?.assignments??{}).includes(person.id))return NextResponse.json({error:"Choose an assigned recipient"},{status:400});
    const token=person.email.trim().toLowerCase()===email?await ensureTripShare(email,tripId,"self"):await ensureTravelerShare(email,tripId,person.id,true);
    if(!token)return NextResponse.json({error:"Could not create a personal link"},{status:400});
    const link=`https://www.whitegloveitineraries.com/form/${encodeURIComponent(token)}`;
    const emailed=body.emailLink?await sendTravelerDetailsRequest(person.email,link):undefined;
    return NextResponse.json({link,emailed},{headers:{"Cache-Control":"private, no-store"}});
  }
  if(body.action==="delete-details"&&body.travelerId)return NextResponse.json({ok:await deleteCollectedDetails(email,tripId,body.travelerId)});
  if (!mayServeCompanionClients(await getPlan(email))) return NextResponse.json({error:`This older form is part of ${PLAN_LABELS.starter} and up.`},{status:403});

  switch (body?.action) {
    case "save": {
      if (!body.template) return NextResponse.json({ ok: false, error: "Nothing to save." }, { status: 400 });
      const ok = await saveFormTemplate(email, tripId, body.template);
      if (!ok) return NextResponse.json({ ok: false, error: "Could not save the form." }, { status: 503 });
      return NextResponse.json({ ok: true, template: await getFormTemplate(email, tripId) });
    }
    case "share": {
      const shareId = await ensureFormShare(email, tripId);
      if (!shareId) return NextResponse.json({ ok: false, error: "Could not create the link." }, { status: 503 });
      return NextResponse.json({ ok: true, shareId });
    }
    default:
      return NextResponse.json({ ok: false, error: "Say what to do with the form." }, { status: 400 });
  }
}
