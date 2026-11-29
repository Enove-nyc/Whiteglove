import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const base = process.env.APP_TEST_URL || "http://127.0.0.1:3012";
const artifacts = process.env.APP_TEST_ARTIFACTS || "/tmp/website-experience";
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}), headless: true });
try {
  for (const [width,height] of [[1440,900],[390,844]]) {
    const page=await browser.newPage({viewport:{width,height},isMobile:width<500,hasTouch:width<500,deviceScaleFactor:1});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"/");
    await page.getByRole("heading",{name:"Plan a trip worth remembering."}).waitFor();
    assert.ok(await page.getByRole("link",{name:"Start an itinerary"}).isVisible());
    assert.ok(await page.getByRole("heading",{name:"Find your travel"}).isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:artifacts+"/home-"+width+".png",fullPage:true});
    await page.getByRole("link",{name:/View all templates/}).click();
    assert.ok(await page.getByRole("link").filter({has:page.getByRole("heading",{name:"A week on Lake Como"})}).isVisible());
    await page.getByLabel("Search destinations").fill("Paris");
    await page.getByRole("status").filter({hasText:/2 itineraries/}).waitFor();
    await page.getByRole("heading",{name:"Four days in Paris",exact:true}).waitFor();
    assert.equal(await page.getByRole("heading",{name:"Three days in Rome",exact:true}).count(),0);
    await page.screenshot({path:artifacts+"/templates-"+width+".png",fullPage:true});
    await page.getByRole("link").filter({has:page.getByRole("heading",{name:"Four days in Paris",exact:true})}).click();
    await page.getByRole("heading",{name:"Four days in Paris",exact:true}).waitFor();
    await page.getByRole("button",{name:"Customize this itinerary",exact:true}).click();
    await page.waitForURL("**/itinerary?fromSample=1");
    await page.getByRole("heading",{name:"Choose dates for this itinerary"}).waitFor();
    const start=page.locator('input[type=date][aria-label="Trip start date"]');
    if(await start.isVisible()) await start.fill("2027-06-01");
    else {
      await page.getByRole("button",{name:"Trip start date: choose a date"}).click();
      await page.getByRole("dialog",{name:"Choose a date"}).getByRole("button",{name:"Today",exact:true}).click();
    }
    await page.getByRole("button",{name:"Set trip dates"}).click();
    const workspace=page.getByRole("navigation",{name:"Trip workspace"});
    await workspace.waitFor();
    await workspace.getByRole("button",{name:"Travelers & sharing"}).click();
    assert.ok(await page.locator("#trip-travelers").evaluate(el=>el.open));
    await workspace.getByRole("button",{name:"Daily schedule"}).click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:artifacts+"/planner-"+width+".png",fullPage:true});
    assert.equal(errors.length,0,errors.join("\n"));
    console.log(`PASS website ${width}: homepage, template search, guest copy, dates, workspace and responsive layout`);
    await page.close();
  }
} finally {await browser.close();}
