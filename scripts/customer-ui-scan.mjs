import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const base=process.env.APP_TEST_URL || "http://127.0.0.1:3012";
const artifacts=process.env.APP_TEST_ARTIFACTS || "/tmp/wg-ui-scan";
await mkdir(artifacts,{recursive:true});
const browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {});
try {
 for (const width of [360,390,1440]) {
   const height=width<500?844:900;
   const page=await browser.newPage({viewport:{width,height},isMobile:width<500,hasTouch:width<500,ignoreHTTPSErrors:base.startsWith("https://")});
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   for (const path of ["/contact","/contact?app=1"]) {
     const response=await page.goto(base+path,{waitUntil:"load"});assert.equal(response.status(),200);
     const message=page.locator("textarea").last();await message.waitFor();
     const before=await message.boundingBox();
     await message.fill(("A long fictional customer support message.\n").repeat(30));
     const style=await message.evaluate(el=>({resize:getComputedStyle(el).resize,width:el.clientWidth,scrollHeight:el.scrollHeight,height:el.clientHeight,parentWidth:el.parentElement.clientWidth}));
     assert.equal(style.resize,"none");
     assert.ok(style.width<=style.parentWidth+1);
     assert.ok(style.scrollHeight>style.height,"long message remains scrollable");
     const after=await message.boundingBox();assert.ok(Math.abs(before.width-after.width)<1 && Math.abs(before.height-after.height)<1);
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     await page.screenshot({path:`${artifacts}/contact-${path.includes("?")?"app":"web"}-${width}.png`,fullPage:true});
   }
   for(const path of ["/app?enter=1","/i/12345678/app","/sample-itineraries","/itinerary","/login?next=%2Fapp"]) {
      const response=await page.goto(base+path,{waitUntil:"load"});assert.equal(response.status(),200);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+" overflows");
      const sizes=await page.locator("textarea").evaluateAll(nodes=>nodes.filter(el=>el.getBoundingClientRect().width>0).map(el=>({resize:getComputedStyle(el).resize,width:el.clientWidth,parent:el.parentElement.clientWidth})));
      for(const el of sizes){assert.equal(el.resize,"none");assert.ok(el.width<=el.parent+1);}
   }
   assert.deepEqual(errors,[]);
   console.log("PASS",width,"website and app contact, long message geometry, entry, demo, templates, planner and sign-in");
   await page.close();
 }
} finally {await browser.close()}
