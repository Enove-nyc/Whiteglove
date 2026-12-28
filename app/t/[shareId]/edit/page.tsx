import Link from "next/link";
import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {accountCookieName,readSessionEmail,tripAccessByCode,getSharedTraveler,getAccountRecord} from "@/lib/account-store";
import {grantOf, webTravelerForDoor} from "@/lib/traveler-identity";
import TravelerDetailsPanel from "@/components/TravelerDetailsPanel";
import {participantsOf} from "@/data/itinerary";
import SharedTripEditor from "@/components/SharedTripEditor";
import TripSuggestionReview from "@/components/TripSuggestionReview";
import {pageLang} from "@/lib/page-lang";
export const dynamic="force-dynamic";
export const metadata={title:"Edit shared plans",robots:{index:false,follow:false}};

const REFUSED = {
  en: "Only organizers can edit",
  es: "Solo los organizadores pueden editar",
  hebrew: "רק המארגנים יכולים לערוך",
} as const;
const BACK = {
  en: "Back to trip",
  es: "Volver al viaje",
  hebrew: "חזרה לטיול",
} as const;
const FALLBACK = {
  en: "the organizer",
  es: "el organizador",
  hebrew: "המארגן",
} as const;

export default async function EditTrip({params, searchParams}:{params:Promise<{shareId:string}>; searchParams:Promise<{lang?:string}>}){
 const {shareId}=await params;
 const lang=pageLang((await searchParams).lang);
 const jar=await cookies();
 const email=readSessionEmail(jar.get(accountCookieName())?.value);
 let trip=email?await tripAccessByCode(shareId,email):null;
 let travelerDoor=false;
 if(!trip){
  const door=await webTravelerForDoor(jar, shareId);
  const grant=door?grantOf(door):null;
  const personal=grant?await getSharedTraveler(shareId, undefined, grant):null;
  if(personal?.privateInvite) travelerDoor=true;
  if(personal?.privateInvite && (personal.traveler.participantRole==="co-organizer" || door?.role==="co-organizer")){
   trip={owner:personal.ownerEmail,tripId:personal.tripId,itinerary:personal.currentItinerary,personal:true,access:{role:"editor" as const,canView:true,canComment:true,canEdit:true}};
  } else if (personal?.privateInvite) {
   trip={owner:personal.ownerEmail,tripId:personal.tripId,itinerary:personal.currentItinerary,personal:true,access:{role:"viewer" as const,canView:true,canComment:false,canEdit:false}};
  }
 }
 if(!email && !trip && !travelerDoor) redirect(`/login?next=${encodeURIComponent("/t/"+shareId+"/edit")}`);
 const ownerName = trip?.owner ? ((await getAccountRecord(trip.owner))?.name || "").trim() : "";
 const displayName = ownerName || (lang==="he" ? FALLBACK.hebrew : FALLBACK[lang]);
 const refused = <main className="mx-auto max-w-3xl space-y-4 p-5" lang={lang} dir={lang==="he"?"rtl":"ltr"}><h1 className="text-2xl font-bold">{lang==="he" ? REFUSED.hebrew : REFUSED[lang]}</h1><Link className="inline-flex min-h-11 items-center font-semibold underline" href={`/t/${encodeURIComponent(shareId)}/app`}>{lang==="he" ? BACK.hebrew : BACK[lang]}</Link></main>;
 if (!trip?.access.canEdit) return refused;
 return <main className="mx-auto max-w-3xl space-y-4 p-5" lang={lang} dir={lang==="he"?"rtl":"ltr"}><Link className="inline-flex min-h-11 items-center font-semibold underline" href={`/t/${encodeURIComponent(shareId)}/app`}>Back to trip</Link><h1 className="text-2xl font-bold">Edit shared plans</h1><p>Changes to shared activities can be published to everyone on the trip. Private documents and household details are not part of this editor.</p><SharedTripEditor shareId={shareId} ownerName={displayName} lang={lang}/>{<TripSuggestionReview shareId={shareId}/>}{trip.personal&&<TravelerDetailsPanel tripId={trip.tripId} people={participantsOf(trip.itinerary).map(p=>({id:p.id,name:p.name,family:p.family,traveling:p.traveling,email:p.email?"available":undefined}))} disabled={false} sharedCode={shareId}/>}</main>
}
