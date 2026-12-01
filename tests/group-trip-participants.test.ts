import assert from "node:assert/strict";
import {it} from "node:test";
import {emptyItinerary,participantsOf,travelersOf,travelerCount,unitsOf,redactForTraveler} from "@/data/itinerary";
import {detailsProgress,TRAVELER_DETAILS_FIELDS,missingRequiredFields} from "@/data/client-form";
it("keeps non-traveling organizers in roster but excludes them from traveler totals",()=>{
 const itin={...emptyItinerary(),travelers:[{id:"o",name:"Organizer",traveling:false},{id:"p",name:"Parent",participantRole:"co-organizer" as const,family:"Family"},{id:"c",name:"Child",family:"Family"},{id:"v",name:"Viewer",traveling:false,participantRole:"viewer" as const}]};
 assert.equal(participantsOf(itin).length,4);
 assert.equal(travelersOf(itin).length,2);
 assert.equal(travelerCount(itin),2);
 assert.equal(unitsOf(itin).length,1);
 assert.equal(participantsOf(redactForTraveler(itin,"c",{individual:true})).find(p=>p.id==="o")?.traveling,false);
});
it("keeps old participants traveling by default and tracks optional details independently",()=>{
 const people=[{id:"legacy",name:"Legacy traveler"},{id:"child",name:"Child"},{id:"owner",name:"Owner",traveling:false}];
 assert.equal(travelersOf({...emptyItinerary(),travelers:people}).length,2);
 assert.deepEqual(detailsProgress(people,[{id:"row",travelerId:"legacy",respondentName:"Legacy",completed:true,answers:{},submittedAt:"2026-12-01"}]).map(p=>p.status),["Complete","Not started"]);
 assert.deepEqual(missingRequiredFields({fields:TRAVELER_DETAILS_FIELDS,updatedAt:""}, {legalName:"Fictional person"}),[]);
});
