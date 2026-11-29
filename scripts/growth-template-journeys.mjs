// Repeatable local-only browser test. The preview may use disposable Redis.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const origin = process.env.GROWTH_TEST_URL || 'http://127.0.0.1:3002';
assert.equal(new URL(origin).hostname, '127.0.0.1', 'Use only a disposable local application');
const browser = await chromium.launch({ ...(process.env.GROWTH_CHROMIUM ? { executablePath: process.env.GROWTH_CHROMIUM } : {}), args:['--no-sandbox'] });
try {
  for (const viewport of [{width:390,height:844},{width:1280,height:900}]) {
    const context = await browser.newContext({viewport});
    const page = await context.newPage();
    await page.goto(`${origin}/sample-itineraries/seven-days-in-italy`);
    await page.getByRole('heading',{name:'7 days in Italy by train',exact:true}).waitFor();
    assert.equal(await page.getByRole('heading',{name:/^Day \d$/}).count(),7);
    assert.equal(await page.getByRole('link',{name:/Hotels in/}).count(),3);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByRole('button',{name:'Customize this itinerary',exact:true}).first().click();
    await page.waitForURL('**/itinerary?fromSample=1');
    await page.getByRole('heading',{name:'Choose dates for this itinerary'}).waitFor();
    await page.getByRole('button',{name:/Trip start date: choose a date/i}).click();
    await page.getByRole('dialog',{name:'Choose a date'}).getByRole('button',{name:'Today',exact:true}).click();
    await page.getByRole('button',{name:'Set trip dates',exact:true}).click();
    await page.getByText('Saved in this browser',{exact:true}).waitFor();
    await page.reload();
    await page.getByRole('button',{name:'Preview the whole itinerary'}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByRole('button',{name:'Preview the whole itinerary'}).click();
    await page.getByRole('dialog').waitFor();
    const body=await page.getByRole('dialog').innerText();
    assert.match(body,/Florence/);assert.match(body,/Venice/);
    console.log(`PASS ${viewport.width}px: template, seven days, three stays, guest copy, date selection, reload and print preview`);
    await context.close();
  }
} finally { await browser.close(); }
