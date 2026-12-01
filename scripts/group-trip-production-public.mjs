import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const base="https://www.whitegloveitineraries.com",kosher="https://www.whiteglovekoshertravel.com",dir="/workspace/artifacts/whiteglove-dec1";
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:"block",viewport:{width:1280,height:900}});
 const page=await context.newPage();
 const status=async url=>{const r=await page.goto(url,{waitUntil:"domcontentloaded",timeout:60000});assert.equal(r?.status(),200,url);return r};
 await status(base+"/");
 await page.getByRole("heading",{name:"Start wherever you are."}).waitFor();
 assert.ok(await page.evaluate(()=>document.querySelector("#start-heading").compareDocumentPosition(document.querySelector("#booking-heading"))&Node.DOCUMENT_POSITION_FOLLOWING));
 assert.doesNotMatch(await page.locator("body").innerText(),/White Glove Kosher Travel|Jewish travel|travel advisor|advisor dashboard/i);
 for(const [width,height] of [[390,844],[768,1024],[1280,900]]){
  await page.setViewportSize({width,height});await page.waitForTimeout(500);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Homepage horizontal overflow");
  await page.screenshot({path:dir+"/production-home-"+width+".png",fullPage:true});
 }
 await status(base+"/i/12345678/app");
 const nav=page.getByRole("navigation",{name:"Trip navigation"});await nav.waitFor();
 for(const [width,height] of [[390,844],[768,1024],[1280,900]]){
  await page.setViewportSize({width,height});await page.waitForTimeout(400);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"App horizontal overflow");
  const rect=await nav.boundingBox();assert.ok(rect&&Math.abs(rect.y+rect.height-height)<2,"Navigation not fixed");
  await page.screenshot({path:dir+"/production-companion-"+width+".png"});
 }
 for(const name of ["Chat","Wallet","Updates","Itinerary"]){await nav.getByRole("button",{name,exact:true}).click();await page.waitForTimeout(150)}
 await status(kosher+"/");
 assert.match(await page.locator("body").innerText(),/Kosher|Jewish/i);
 assert.ok(await page.locator('a[href^="https://www.whitegloveitineraries.com/itinerary"]').count());
 for(const [width,height] of [[390,844],[768,1024],[1280,900]]){
  await page.setViewportSize({width,height});await page.waitForTimeout(400);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Kosher homepage horizontal overflow");
  await page.screenshot({path:dir+"/production-kosher-"+width+".png",fullPage:true});
 }
 console.log("PASS public production home hierarchy, neutral copy, demo navigation, active separate discovery homepage, outbound planner link and all three viewport layouts");
 for(const route of ["/find/flights","/find/hotels","/find/car-rentals","/find/things-to-do","/transfers","/esim","/travel-insurance"]){
  await status(base+route);console.log("PASS route",route);
 }
 for(const route of ["/destinations","/things-to-do","/kosher","/heritage","/plan"]){await status(kosher+route);console.log("PASS discovery",route)}
}finally{await browser.close()}
