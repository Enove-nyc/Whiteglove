// Local fixture only: no production cookies, credentials, emails or data.
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID, pbkdf2Sync } from "node:crypto";
import { chromium } from "playwright";
const base = process.env.COMPANION_TEST_URL || "http://127.0.0.1:3012", redis = process.env.COMPANION_TEST_REDIS_URL || "http://127.0.0.1:6380";
for (const target of [base,redis]) assert.equal(new URL(target).hostname,"127.0.0.1");
const suffix = randomBytes(6).toString("hex"), secret = "isolated-companion-test-secret";
const owner = "owner-"+suffix+"@example.test", alice = "alice-"+suffix+"@example.test", bob = "bob-"+suffix+"@example.test", other = "other-"+suffix+"@example.test";
const now = new Date().toISOString();
const fixturePassword="Local-fixture-password-9!";
const keys = new Set();
const cookie = email => "white_glove_account="+encodeURIComponent(email)+"."+createHmac("sha256",secret).update(email).digest("base64url");
const auth = email => email ? {Cookie:cookie(email)} : {};
async function command(...args) {
  const result=await (await fetch(redis,{method:"POST",body:JSON.stringify(args)})).json();assert.ok(!result.error,result.error);return result.result;
}
async function put(key,value) {keys.add(key);await command("SET",key,JSON.stringify(value));}
async function post(path,email,data) {return fetch(base+path,{method:"POST",headers:{...auth(email),Origin:base,"Content-Type":"application/json"},body:JSON.stringify(data)});}
async function chat(email,code,action,extra={}) {return post("/api/trip-group",email,{code,action,...extra});}
async function ok(response) {const json=await response.json();assert.equal(response.status,200,JSON.stringify(json));return json;}
const passA=randomUUID(), passB=randomUUID();
const fixtureFile = id => ({id,kind:"boarding-pass",name:id===passA?"Alice sample pass":"Bob sample pass",bytes:10,contentType:"image/png",addedAt:now,travelerId:id===passA?"alice":"bob"});
const itinerary = {title:"Fictional identity trip",startDate:"2027-06-01",endDate:"2027-06-02",travelers:[{id:"alice",name:"Alice",email:alice},{id:"bob",name:"Bob",email:bob}],flights:[{id:"flight",from:"JFK",to:"FCO",date:"2027-06-01",departTime:"10:00",attachments:[fixtureFile(passA),fixtureFile(passB)]}],lodging:[],activities:[]};
const trip = {id:"family-trip-"+suffix,name:itinerary.title,itinerary,route:[],createdAt:now,updatedAt:now};
const oldCode="legacy-"+suffix, publicCode="public-"+suffix;
const legacy={...trip,id:"legacy-trip-"+suffix,name:"Old shared trip",shareId:publicCode,travelerShares:{alice:oldCode}};
const duplicate={...trip,id:"duplicate-trip-"+suffix,name:"Duplicate email example",itinerary:{...itinerary,travelers:[{id:"one",name:"One",email:alice},{id:"two",name:"Two",email:alice}]}};
let browser;
try {
  for (const email of [owner,alice,bob,other]) {
    const salt=randomBytes(16).toString("hex");
    await put("white-glove:account:"+email,{email,name:email===owner?"Organizer":email===alice?"Alice":email===bob?"Bob":"Other",salt,passwordHash:pbkdf2Sync(fixturePassword,salt,120000,64,"sha256").toString("hex"),createdAt:now,verifiedAt:now});
    await put("white-glove:account-data:"+email,{route:[],favorites:[]});
  }
  await put("white-glove:account-data:"+owner,{route:[],favorites:[],activeTripId:trip.id,trips:[trip,duplicate,legacy]});
  await put("white-glove:traveler-share:"+oldCode,{ownerEmail:owner,tripId:legacy.id,travelerId:"alice"});
  await put("white-glove:itinerary-share:"+publicCode,{ownerEmail:owner,kind:"client"});
  for (const id of [passA,passB]) await put("white-glove:attachment:"+id,{owner,contentType:"image/png",kind:"boarding-pass",name:fixtureFile(id).name,addedAt:now,data:"iVBORw0KGgo="});
  const create = travelerId => post("/api/account/traveler-share",owner,{action:"link",tripId:trip.id,travelerId});
  const [first,again] = await Promise.all([create("alice").then(ok),create("alice").then(ok)]);
  assert.equal(first.shareId,again.shareId,"Concurrent invitations must reuse one code");
  const a=first.shareId,b=(await ok(await create("bob"))).shareId;
  assert.notEqual(a,b);
  keys.add("white-glove:traveler-share:"+a);keys.add("white-glove:traveler-share:"+b);
  assert.equal((await post("/api/account/traveler-share",owner,{action:"link",tripId:duplicate.id,travelerId:"one"})).status,400);
  const ownerCode=(await ok(await post("/api/account/companion-code",owner,{tripId:trip.id}))).code;
  keys.add("white-glove:itinerary-share:"+ownerCode);
  const one=await ok(await chat(alice,a,"join",{name:"Not Alice"}));
  const two=await ok(await chat(alice,a,"read"));
  const bobMember=await ok(await chat(bob,b,"read"));
  const organizer=await ok(await chat(owner,ownerCode,"read"));
  assert.equal(one.member.id,two.member.id);
  assert.equal(one.member.name,"Alice");
  assert.notEqual(one.member.id,bobMember.member.id);
  assert.notEqual(one.member.id,organizer.member.id);
  assert.equal((await ok(await chat(owner,a,"read"))).member.id,organizer.member.id);
  await ok(await chat(alice,a,"send",{text:"Hello from phone"}));
  await ok(await chat(alice,a,"send",{text:"Hello from computer"}));
  await ok(await chat(owner,ownerCode,"send",{text:"Organizer reply"}));
  const messages=(await ok(await chat(bob,b,"read"))).messages;
  assert.equal(messages.length,3);assert.equal(messages[0].memberId,messages[1].memberId);assert.equal(messages[2].memberId,organizer.member.id);
  assert.equal((await chat(other,a,"read")).status,404);
  assert.equal((await chat(bob,a,"read")).status,404);
  assert.equal((await chat(null,a,"join",{name:"Anonymous"})).status,401);
  assert.equal((await chat(alice,ownerCode,"read")).status,404);
  assert.equal((await chat(alice,oldCode,"read")).status,404);
  assert.equal((await chat(other,publicCode,"read")).status,404);
  assert.equal((await fetch(base+"/t/"+oldCode+"/calendar")).status,404);
  assert.equal((await fetch(base+"/t/"+oldCode+"/calendar",{headers:auth(other)})).status,404);
  assert.equal((await fetch(base+"/t/"+oldCode+"/calendar",{headers:auth(alice)})).status,200);
  assert.equal((await fetch(base+"/i/"+publicCode+"/calendar")).status,200);
  await ok(await chat(bob,b,"send",{channel:"hotels",text:"Hotel channel only"}));
  assert.equal((await ok(await chat(alice,a,"read",{channel:"hotels"}))).messages.length,1);
  assert.equal((await ok(await chat(alice,a,"read"))).messages.length,3);
  assert.equal((await chat(alice,a,"send",{channel:"unknown-channel",text:"Test"})).status,400);
  for (const [who,code,file,status] of [[alice,a,passA,200],[alice,a,passB,404],[bob,b,passB,200],[bob,b,passA,404],[other,a,passA,404],[null,ownerCode,passA,404]]) {
    assert.equal((await fetch(base+"/api/trip-file/"+code+"?id="+file,{headers:auth(who)})).status,status);
  }
  assert.equal((await fetch(base+"/i/"+ownerCode+"/calendar",{headers:auth(other)})).status,404);
  assert.equal((await fetch(base+"/i/"+ownerCode+"/calendar",{headers:auth(owner)})).status,200);
  assert.equal((await fetch(base+"/t/"+a+"/calendar",{headers:auth(bob)})).status,404);
  assert.equal((await fetch(base+"/t/"+a+"/calendar",{headers:auth(alice)})).status,200);
  const executable=process.env.CHROMIUM_EXECUTABLE || process.env.COMPANION_CHROMIUM;
  browser=await chromium.launch(executable ? {executablePath:executable} : {});
  for (const viewport of [{width:390,height:844},{width:1440,height:900}]) {
    const context=await browser.newContext({viewport,serviceWorkers:"block"});
    const login = await context.request.post(base+"/api/account/login",{data:{email:alice,password:fixturePassword}});
    assert.equal(login.status(),200,"Same account signs in independently on each device");
    const page=await context.newPage();
    await page.goto(base+"/app?enter=1",{waitUntil:"load"});
    await page.getByRole("link",{name:itinerary.title}).waitFor();
    // A personal code typed on a new device resolves to its account-bound invitation.
    await page.getByRole("textbox",{name:"Trip code or link"}).fill(a);
    await page.getByRole("button",{name:"Open trip",exact:true}).click();
    await page.waitForURL("**/t/"+a+"/app");
    await page.getByRole("navigation",{name:"Trip navigation"}).getByRole("button",{name:/^Messages/}).click();
    await page.getByText("Chatting as Alice",{exact:true}).waitFor();
    assert.equal(await page.getByText("Your name in this trip",{exact:true}).count(),0);
    await page.getByText("Organizer reply",{exact:true}).waitFor();
    assert.equal(await page.getByText("You",{exact:true}).count(),2);
    await page.getByRole("navigation",{name:"Trip navigation"}).getByRole("button",{name:"You",exact:true}).click();
    assert.equal(await page.getByLabel("Your personal trip code").inputValue(),a);
    await context.close();
  }
  assert.equal((await post("/api/account/traveler-share",owner,{action:"revoke",tripId:trip.id,travelerId:"alice"})).status,200);
  assert.equal((await chat(alice,a,"read")).status,404);
  assert.equal((await fetch(base+"/api/trip-file/"+a+"?id="+passA,{headers:auth(alice)})).status,404);
  const replacement=(await ok(await create("alice"))).shareId;keys.add("white-glove:traveler-share:"+replacement);
  assert.notEqual(replacement,a);
  const rejoined=await ok(await chat(alice,replacement,"read"));
  assert.equal(rejoined.member.id,one.member.id,"Replacing an invitation must not create another person");
  console.log("PASS: concurrent personal invites, unique accounts, same identity on phone/desktop, organizer shared chat, private documents, revoked/reissued access, and saved trip discovery.");
} finally {
  if(browser)await browser.close();
  for(const email of [alice,bob,other,owner]) keys.add("white-glove:traveler-invites:"+email);
  for(const key of keys) await command("DEL",key);
}
