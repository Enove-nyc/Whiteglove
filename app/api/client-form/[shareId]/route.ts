import { NextRequest, NextResponse } from "next/server";
import { getSharedForm, submitFormResponse, getAssignedTravelerDetails, saveAssignedTravelerDetails, readSessionEmail, accountCookieName, type TravelerGrant } from "@/lib/account-store";
import { requestTraveler, travelerCodesEnabled } from "@/lib/traveler-identity";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";

export const dynamic = "force-dynamic";

/**
 * A traveler's own side of a pre-trip form — no account, just the link the
 * planner sent. GET returns the template only, never any answer anybody
 * else already submitted (see getSharedForm). POST is the only door a
 * respondent has, and only ever adds a response — nothing here can read,
 * change or remove one that already exists.
 */

export async function GET(request: NextRequest, { params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  // App 2.1.19 G19: the app (Bearer) reads the traveler-details form the organizer assigned to it.
  // Only a traveler the form is assigned to gets it; the app tells it from an open form by "people".
  if (request.headers.get("authorization") && travelerCodesEnabled()) {
    const who = await requestTraveler(request, shareId).catch(() => ({ grant: null, failure: undefined }));
    if (who.failure) return NextResponse.json({ error: who.failure.message }, { status: who.failure.status, headers: { "Cache-Control": "private, no-store" } });
    const assigned = who.grant ? await getAssignedTravelerDetails(shareId, "", who.grant) : null;
    if (assigned) {
      const { fields, note, updatedAt } = assigned.template;
      return NextResponse.json(
        {
          template: { fields, ...(note ? { note } : {}), ...(updatedAt ? { updatedAt } : {}) },
          ...(assigned.tripName ? { tripName: assigned.tripName } : {}),
          people: assigned.people.map((p) => ({ id: p.id, name: p.name })),
          ...(assigned.drafts && Object.keys(assigned.drafts).length ? { drafts: assigned.drafts } : {}),
          ...(assigned.progress ? { progress: assigned.progress } : {}),
        },
        { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } },
      );
    }
  }
  const shared = await getSharedForm(shareId);
  if (!shared) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json(shared);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ shareId: string }> }) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "That request did not come from this site." }, { status: 403 });
  }
  const { shareId } = await params;

  const limited = await rateLimit(`client-form-submit:${shareId}`, { limit: 30, windowSeconds: 3600 });
  if (!limited.ok) return NextResponse.json({ error: "That is a lot at once — try again shortly." }, { status: 429 });

  const body = (await request.json().catch(() => null)) as { respondentName?: string; answers?: Record<string, string>; assignedAnswers?:Record<string,Record<string,string>>; complete?:boolean } | null;
  if(body?.assignedAnswers){
    const bearer=request.headers.get("authorization");
    const email=bearer?null:readSessionEmail(request.cookies.get(accountCookieName())?.value);
    // A personal-code holder (door cookie) or the app (bearer) fills in their own details too.
    let grant:TravelerGrant|null=null;
    if(travelerCodesEnabled()){
      const who=await requestTraveler(request,shareId).catch(()=>({grant:null,failure:undefined}));
      if(who.failure)return NextResponse.json({error:who.failure.message},{status:who.failure.status});
      grant=who.grant;
    }
    if((!email&&!grant) || !await getAssignedTravelerDetails(shareId,email??"",grant))return NextResponse.json({error:"Sign in with your own invitation"},{status:404});
    try {const ok=await saveAssignedTravelerDetails(shareId,email??"",body.assignedAnswers,body.complete===true,grant);return NextResponse.json(ok?{ok:true}:{error:"Check required details and retry"},{status:ok?200:400});} catch{return NextResponse.json({error:"Private details could not be saved. Try again."},{status:503});}
  }
  if (!body?.respondentName?.trim()) return NextResponse.json({ error: "Say whose answers these are." }, { status: 400 });
  const ok = await submitFormResponse(shareId, body.respondentName, body.answers ?? {});
  if (!ok) return NextResponse.json({ error: "That didn't go through." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
