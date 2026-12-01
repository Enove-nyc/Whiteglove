// Isolated fictional account fixture; never run against production storage.
import assert from "node:assert/strict";
import {createHmac,randomBytes,pbkdf2Sync} from "node:crypto";
import {chromium} from "playwright";
import {mkdir} from "node:fs/promises";
const base="http://127.0.0.1:3012",redis="http://127.0.0.1:6380",secret="isolated-companion-test-secret",suffix=randomBytes(6).toString("hex"),now=new Date().toISOString();
const password="Local fictional account password-8!";
const owner="owner-"+suffix+"@example.test",parent="parent-"+suffix+"@example.test",friend="friend-"+suffix+"@example.test";
const cookie=email=>encodeURIComponent(email)+"."+createHmac("sha256",secret).update(email).digest("base64url");
const auth=email=>({Cookie:"white_glove_account="+cookie(email)});
async function command(...args){const d=await (await fetch(redis,{method:"POST",body:JSON.stringify(args)})).json();assert.ok(!d.error,d.error);return d.result}
const keys=[];async function put(k,v){keys.push(k);await command("SET",k,JSON.stringify(v))}
async function post(path,email,body,status=200){const r=await fetch(base+path,{method:"POST",headers:{...auth(email),Origin:base,"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await r.json();assert.equal(r.status,status,JSON.stringify(d));return d}
async function get(path,email){const r=await fetch(base+path,{headers:auth(email)});assert.equal(r.status,200);return r.json()}
const itinerary={title:"Fictional family holiday",travelers:[{id:"owner",name:"Trip owner",email:owner,traveling:false},{id:"parent",name:"Rachel",email:parent,family:"Family One",participantRole:"co-organizer"},{id:"child",name:"Child",family:"Family One"},{id:"friend",name:"Friend",email:friend,family:"Family Two"}],flights:[],lodging:[],activities:[],startDate:"2027-06-01",endDate:"2027-06-02"};
const trip={id:"group-"+suffix,name:itinerary.title,itinerary,route:[],updatedAt:now,createdAt:now};
let browser;
try{
 for(const email of [owner,parent,friend]){await put("white-glove:account:"+email,{email,name:email,plan:email===owner?"one_trip":"free",salt:"fixture",passwordHash:pbkdf2Sync(password,"fixture",120000,64,"sha256").toString("hex"),createdAt:now,verifiedAt:now});await put("white-glove:account-data:"+email,{route:[],favorites:[]})}
 await put("white-glove:account-data:"+owner,{route:[],favorites:[],activeTripId:trip.id,trips:[trip],favorites:[{id:"sample",name:"Fictional place",address:"Sample address"}]});
 for(const host of ["www.whitegloveitineraries.com","www.whiteglovekoshertravel.com"]){
  const response=await fetch(base+"/api/account/login",{method:"POST",headers:{Host:host,"Content-Type":"application/json"},body:JSON.stringify({email:owner,password})});
  assert.equal(response.status,200);assert.equal((await response.json()).email,owner);
  const signed=await fetch(base+"/api/account/itinerary?trip="+trip.id,{headers:{Cookie:response.headers.getSetCookie()[0].split(";")[0],Host:host}});assert.equal(signed.status,200);assert.equal((await signed.json()).itinerary.title,itinerary.title);
  const me=await fetch(base+"/api/account/me",{headers:{Cookie:response.headers.getSetCookie()[0].split(";")[0],Host:host}});const meData=await me.json();assert.equal(meData.plan,"one_trip");assert.equal(meData.data.favorites[0].name,"Fictional place");
 }
 const path="/api/account/client-form?details=1&trip="+trip.id;
 assert.equal((await get(path,owner)).progress.length,3);
 await post("/api/account/client-form",owner,{action:"collect",mode:"individual",tripId:trip.id});
 let d=await get(path,owner);assert.equal(d.template.collection.assignments.friend,"friend");assert.equal(d.template.collection.assignments.child,undefined);
 await post("/api/account/client-form",owner,{action:"collect",mode:"household",representativeId:"parent",tripId:trip.id});
 d=await get(path,owner);assert.equal(d.template.collection.assignments.child,"parent");assert.equal(d.template.collection.assignments.friend,"friend");
 const link=await post("/api/account/client-form",owner,{action:"details-link",travelerId:"parent",tripId:trip.id});
 const code=new URL(link.link).pathname.split("/").pop(); keys.push("white-glove:traveler-share:"+code);
 await post("/api/client-form/"+code,friend,{assignedAnswers:{child:{legalName:"Not authorized"}},complete:false},404);
 await post("/api/client-form/"+code,parent,{assignedAnswers:{parent:{legalName:"Rachel Sample"}},complete:false});
 assert.equal((await get(path,owner)).progress.filter(p=>p.complete).length,1);
 await post("/api/client-form/"+code,parent,{assignedAnswers:{parent:{legalName:"Rachel Sample"},child:{legalName:"Fictional Child"}},complete:true});
 assert.equal((await get(path,owner)).progress.filter(p=>p.complete).length,2);
 const stored=await command("GET","white-glove:account-data:"+owner);
 assert.ok(!stored.includes("Fictional Child")&&!stored.includes("Rachel Sample"),"Private details must not be plaintext");
 const results=await get("/api/account/client-form?trip="+trip.id,owner);assert.ok(results.responses.some(r=>r.answers.legalName==="Fictional Child"));
 const co=await fetch(base+"/t/"+code+"/edit",{headers:auth(parent)});assert.equal(co.status,200);
 const shared="/api/account/itinerary/shared?share="+code;
 const delegated=await get(path+"&share="+code,parent);assert.equal(delegated.progress.length,3);
 assert.equal((await fetch(base+"/api/account/client-form?trip="+trip.id+"&share="+code,{headers:auth(parent)})).status,404);
 assert.equal((await fetch(base+path+"&share="+code,{headers:auth(friend)})).status,404);
 await post("/api/account/client-form",parent,{action:"collect",mode:"household",representativeId:"parent",tripId:trip.id,share:code});
 await post("/api/account/client-form",parent,{action:"delete-details",travelerId:"child",tripId:trip.id,share:code},404);
 const editable=await get(shared,parent);assert.equal(editable.canEdit,true);
 assert.equal((await fetch(base+shared,{headers:auth(friend)})).status,404);
 editable.itinerary.activities.push({id:"co-plan",name:"Fictional family picnic",date:"2027-06-01"});
 await post(shared,parent,{itinerary:editable.itinerary,expectedUpdatedAt:editable.itinerary.updatedAt});
 const updated=await get("/api/account/itinerary?trip="+trip.id,owner);assert.ok(updated.itinerary.activities.some(a=>a.id==="co-plan"));assert.equal(updated.itinerary.travelers.length,4);
 const friendLink=await post("/api/account/client-form",owner,{action:"details-link",travelerId:"friend",tripId:trip.id});
 const friendCode=new URL(friendLink.link).pathname.split("/").pop();keys.push("white-glove:traveler-share:"+friendCode);
 assert.equal((await fetch(base+"/api/account/itinerary/shared?share="+friendCode,{headers:auth(friend)})).status,404);
 await post("/api/client-form/"+friendCode,friend,{assignedAnswers:{friend:{legalName:"Fictional friend"}},complete:true});
 assert.equal((await get(path,owner)).progress.filter(p=>p.complete).length,3);
 await post("/api/trip-group",parent,{code,action:"send",text:"Picnic is planned"});
 const messages=await post("/api/trip-group",friend,{code:friendCode,action:"read"});assert.ok(messages.messages.some(m=>m.text==="Picnic is planned"));

 assert.equal((await fetch(base+"/t/"+code+"/app",{headers:auth(parent)})).status,200);
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||"/usr/bin/chromium",args:["--no-sandbox"]});
 const dir="/workspace/artifacts/whiteglove-dec1";await mkdir(dir,{recursive:true});
 for(const [width,height] of [[390,844],[768,1024],[1280,900]]){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:"block"});
  await ctx.addCookies([{name:"white_glove_account",value:cookie(parent),url:base}]);
  const page=await ctx.newPage();await page.goto(base+"/form/"+code);await page.getByRole("button",{name:"Submit all details"}).waitFor();
  assert.equal(await page.getByText("2 of 2 complete",{exact:true}).count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"form overflow");
  await page.screenshot({path:dir+"/traveler-details-"+width+".png",fullPage:true});
  await page.keyboard.press("Tab");assert.ok(await page.evaluate(()=>document.activeElement!==document.body));
  await page.goto(base+"/t/"+code+"/edit");await page.getByRole("heading",{name:"Edit shared plans"}).waitFor();
  await page.getByText("3 of 3 travelers complete",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"View private collected details"}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"co-organizer overflow");
  await page.screenshot({path:dir+"/co-organizer-"+width+".png",fullPage:true});
  await ctx.close();
  const ownerContext=await browser.newContext({viewport:{width,height},serviceWorkers:"block"});
  await ownerContext.addCookies([{name:"white_glove_account",value:cookie(owner),url:base}]);
  const ownerPage=await ownerContext.newPage();await ownerPage.goto(base+"/itinerary?trip="+trip.id);
  await ownerPage.getByRole("button",{name:"View trip setup"}).click();await ownerPage.getByText("Traveler details: 3 of 3 complete",{exact:true}).waitFor();
  assert.ok(await ownerPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"owner checklist overflow");
  await ownerPage.getByText("Traveler details: 3 of 3 complete",{exact:true}).scrollIntoViewIfNeeded();
  await ownerPage.screenshot({path:dir+"/trip-readiness-"+width+".png"});
  await ownerContext.close();
 }
 const changed=(await get("/api/account/itinerary?trip="+trip.id,owner)).itinerary;
 changed.travelers.find(p=>p.id==="child").family="Separate household";
 await post("/api/account/itinerary",owner,{itinerary:changed,tripId:trip.id});
 const response=await fetch(base+"/form/"+code,{headers:auth(parent)});assert.equal(response.status,200);assert.ok(!(await response.text()).includes("Fictional Child"),"Former household members must no longer be visible to the representative");
 await post("/api/account/client-form",owner,{action:"delete-details",travelerId:"child",tripId:trip.id});
 assert.equal((await get(path,owner)).progress.filter(p=>p.complete).length,2);
 console.log("PASS role exclusion, individual/household assignments, private encryption, per-person progress, isolation, co-organizer route, itinerary access, three form viewports, deletion");
}finally{await browser?.close();for(const k of keys)await command("DEL",k)}
