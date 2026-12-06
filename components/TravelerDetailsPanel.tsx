"use client";
import { useEffect, useState } from "react";
import { travelerUnitKey, type ItinTraveler } from "@/data/itinerary";
import { fieldLabel, TRAVELER_DETAILS_FIELDS, type ClientFormTemplate, type ClientFormResponse } from "@/data/client-form";

const answerLabels = new Map(TRAVELER_DETAILS_FIELDS.map(field => [field.id, field.id === "legalName" ? "Full name" : fieldLabel(field)]));
type State={template:ClientFormTemplate|null;progress:{id:string;name:string;status:string;complete:boolean}[];legacyForm:boolean};
export default function TravelerDetailsPanel({tripId,people,disabled,onProgress,sharedCode}:{tripId:string;people:ItinTraveler[];disabled:boolean;onProgress?:(summary:{tripId:string;complete:number;total:number})=>void;sharedCode?:string}){
 const [data,setData]=useState<State|null>(null),[mode,setMode]=useState<"individual"|"household">("individual"),[rep,setRep]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[links,setLinks]=useState<Record<string,string>>({}),[response,setResponse]=useState<ClientFormResponse[]|null>(null);
 const requestUrl=`/api/account/client-form?trip=${encodeURIComponent(tripId)}&details=1${sharedCode?"&share="+encodeURIComponent(sharedCode):""}`;
 const travelers=people.filter(p=>p.traveling!==false), representative=people.find(p=>p.id===rep);
 async function refreshProgress() {
   try {
     const result = await fetch(requestUrl, { cache: "no-store" });
     if (!result.ok) throw new Error();
     setData(await result.json());
     return true;
   } catch {
     setError("Your change was saved, but progress could not be refreshed. Reload to see the latest details.");
     return false;
   }
 }
 useEffect(()=>{let active=true;fetch(requestUrl,{cache:"no-store"}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(active)setData(d)}).catch(()=>{if(active)setError("Could not load traveler details. Reload to retry.")});return()=>{active=false}},[requestUrl]);
 const send=async(body:Record<string,unknown>)=>{setBusy(true);setError("");setNotice("");try{const r=await fetch("/api/account/client-form",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tripId,share:sharedCode,...body})});const d=await r.json();if(!r.ok||d.ok===false)throw Error(d.error||"Could not save");return d;}catch(e){setError(e instanceof Error?e.message:"Connection lost. Try again.");return null;}finally{setBusy(false)}};
 const household=representative?travelers.filter(p=>travelerUnitKey(p)===travelerUnitKey(representative)):[];
 const assigned=Object.values(data?.template?.collection?.assignments??{});
 const completed=data?.progress.filter(p=>p.complete).length??0;
 useEffect(()=>{if(data)onProgress?.({tripId,complete:completed,total:data.progress.length})},[data,completed,tripId,onProgress]);
 return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
 <h3 className="font-bold">Trip readiness · Traveler details</h3>
 <p role="status" className="text-sm">{data?`${completed} of ${data.progress.length} travelers complete`:"Loading details…"}</p>
 <p className="text-sm text-slate-600">Optional. Your trip, documents and updates remain available.</p>
 {data?.progress.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{p.name}</span><span>{p.status}</span>{!sharedCode&&p.status!=="Not started"&&<button type="button" disabled={busy} className="min-h-11 text-red-800 underline" onClick={async()=>{if(confirm(`Delete collected details for ${p.name}?`)){const result=await send({action:"delete-details",travelerId:p.id});if(result){setResponse(null);await refreshProgress();}}}}>Remove details</button>}</div>)}
 {data?.legacyForm?<p className="text-sm">This trip has an existing form. Its responses and links are preserved; use a different trip to start a new details request.</p>:<details><summary className="min-h-11 cursor-pointer font-semibold">Collect traveler details</summary>
 <fieldset className="space-y-2"><legend className="text-sm font-semibold">Who completes the details?</legend><label className="flex min-h-11 items-center gap-2"><input type="radio" checked={mode==="individual"} onChange={()=>setMode("individual")}/> Each traveler separately</label><label className="flex min-h-11 items-center gap-2"><input type="radio" checked={mode==="household"} onChange={()=>setMode("household")}/> One person for their household</label></fieldset>
 {mode==="household"&&<label className="block text-sm font-semibold">Household representative<select className="mt-1 min-h-11 w-full rounded-lg border px-3" value={rep} onChange={e=>setRep(e.target.value)}><option value="">Choose a person</option>{people.filter(p=>p.email).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
 <p className="rounded-lg bg-slate-50 p-3 text-sm">{mode==="household"?representative?`${representative.name} will receive one link and complete details for ${household.length} traveler(s): ${household.map(p=>p.name).join(", ") || "none"}. Set the same household name on family members first.`:"Choose a representative with an email.":`${travelers.filter(p=>p.email).length} travelers with emails can receive individual links. For children or travelers without email, choose a household representative.`} Only the assigned person and trip owner can see the collected details. No signature or payment authorization is requested. Creating a personal link also grants trip access.</p>
 <button type="button" disabled={busy||disabled||mode==="household"&&(!rep||!household.length)} onClick={async()=>{if(await send({action:"collect",mode,representativeId:rep}) && await refreshProgress()){setNotice("Details request saved. Choose who to send a link to below.");}}} className="min-h-11 rounded-lg bg-[#15204A] px-4 text-white font-semibold">{busy?"Saving…":"Save details request"}</button></details>}
 {people.filter(p=>assigned.includes(p.id)).map(p=><div key={p.id} className="rounded-lg border border-slate-200 p-3 space-y-2"><p className="text-sm font-semibold">{p.name} · {data?.progress.filter(q=>data.template?.collection?.assignments[q.id]===p.id&&!q.complete).length} outstanding</p><div className="flex flex-wrap gap-3"><button type="button" className="min-h-11 underline text-sm" disabled={busy||disabled} onClick={async()=>{const d=await send({action:"details-link",travelerId:p.id});if(d)setLinks(v=>({...v,[p.id]:d.link}));}}>Open or copy link</button><button type="button" className="min-h-11 underline text-sm" disabled={busy||disabled} onClick={async()=>{const d=await send({action:"details-link",travelerId:p.id,emailLink:true});if(d){setLinks(v=>({...v,[p.id]:d.link}));if(d.emailed)setNotice("Email sent");else setError("Email could not be sent. The personal link is available below.");}}}>Email / resend</button></div>{links[p.id]&&<><a className="inline-flex min-h-11 items-center font-semibold underline" href={links[p.id]}>Open details form</a><input className="min-h-11 w-full rounded-lg border px-2 text-sm" aria-label={`Personal link for ${p.name}`} readOnly value={links[p.id]} onFocus={e=>e.target.select()}/></>}</div>)}
 {!sharedCode&&data?.progress.some(person=>person.status!=="Not started")&&<button type="button" className="min-h-11 text-sm underline" onClick={async()=>{try{const r=await fetch(`/api/account/client-form?trip=${encodeURIComponent(tripId)}`,{cache:"no-store"});if(!r.ok)throw Error();setResponse((await r.json()).responses.filter((x:ClientFormResponse)=>x.travelerId));}catch{setError("Could not read details");}}}>View private collected details</button>}
 {response&&<div className="space-y-2"><button className="min-h-11 underline" onClick={()=>setResponse(null)}>Hide private details</button>{response.map(r=><details key={r.id}><summary className="min-h-11 cursor-pointer">{r.respondentName}</summary>{Object.entries(r.answers).map(([k,v])=><p key={k} className="break-words text-sm">{answerLabels.get(k)??k}: {v}</p>)}</details>)}</div>}
 {notice&&<p role="status" className="text-sm">{notice}</p>}{error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
 </section>;
}
