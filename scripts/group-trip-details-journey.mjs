// Isolated fictional account fixture; never run against production storage.
import assert from "node:assert/strict";
import {createHmac,randomBytes} from "node:crypto";
import {chromium} from "playwright";
import {mkdir} from "node:fs/promises";
const base="http://127.0.0.1:3012",redis="http://127.0.0.1:6380",secret="isolated-companion-test-secret",suffix=randomBytes(6).toString("hex"),now=new Date().toISOString();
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
 for(const email of [owner,parent,friend]){await put("white-glove:account:"+email,{email,name:email,salt:"fixture",passwordHash:"fixture",createdAt:now,verifiedAt:now});await put("white-glove:account-data:"+email,{route:[],favorites:[]})}
 await put("white-glove:account-data:"+owner,{route:[],favorites:[],activeTripId:trip.id,trips:[trip]});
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
 const editable=await get(shared,parent);assert.equal(editable.canEdit,true);
 assert.equal((await fetch(base+shared,{headers:auth(friend)})).status,404);
 editable.itinerary.activities.push({id:"co-plan",name:"Fictional family picnic",date:"2027-06-01"});
 await post(shared,parent,{itinerary:editable.itinerary,expectedUpdatedAt:editable.itinerary.updatedAt});
 const updated=await get("/api/account/itinerary?trip="+trip.id,owner);assert.ok(updated.itinerary.activities.some(a=>a.id==="co-plan"));assert.equal(updated.itinerary.travelers.length,4);
 const friendLink=await post("/api/account/client-form",owner,{action:"details-link",travelerId:"friend",tripId:trip.id});
 const friendCode=new URL(friendLink.link).pathname.split("/").pop();keys.push("white-glove:traveler-share:"+friendCode);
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
  await page.keyboard.press("Tab");await page.screenshot({path:dir+"/traveler-details-"+width+".png",fullPage:true});
  await ctx.close();
 }
 await post("/api/account/client-form",owner,{action:"delete-details",travelerId:"child",tripId:trip.id});
 assert.equal((await get(path,owner)).progress.filter(p=>p.complete).length,2);
 console.log("PASS role exclusion, individual/household assignments, private encryption, per-person progress, isolation, co-organizer route, itinerary access, three form viewports, deletion");
}finally{await browser?.close();for(const k of keys)await command("DEL",k)}
