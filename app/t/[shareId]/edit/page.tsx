import Link from "next/link";
import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {accountCookieName,readSessionEmail,tripAccessByCode} from "@/lib/account-store";
import TravelerDetailsPanel from "@/components/TravelerDetailsPanel";
import {participantsOf} from "@/data/itinerary";
import SharedTripEditor from "@/components/SharedTripEditor";
export const dynamic="force-dynamic";
export const metadata={title:"Edit shared plans",robots:{index:false,follow:false}};
export default async function EditTrip({params}:{params:Promise<{shareId:string}>}){
 const {shareId}=await params;const email=readSessionEmail((await cookies()).get(accountCookieName())?.value);
 if(!email)redirect(`/login?next=${encodeURIComponent("/t/"+shareId+"/edit")}`);
 const trip=await tripAccessByCode(shareId,email);
 return <main className="mx-auto max-w-3xl space-y-4 p-5"><Link className="inline-flex min-h-11 items-center font-semibold underline" href={`/t/${encodeURIComponent(shareId)}/app`}>Back to trip</Link><h1 className="text-2xl font-bold">Edit shared plans</h1>{trip?.access.canEdit?<><p>Changes to shared activities can be published to everyone on the trip. Private documents and household details are not part of this editor.</p><SharedTripEditor shareId={shareId} ownerName="Trip owner"/>{trip.personal&&<TravelerDetailsPanel tripId={trip.tripId} people={participantsOf(trip.itinerary).map(p=>({id:p.id,name:p.name,family:p.family,traveling:p.traveling,email:p.email?"available":undefined}))} disabled={false} sharedCode={shareId}/>}</>:<p role="alert">You do not have editing access to this trip.</p>}</main>
}
