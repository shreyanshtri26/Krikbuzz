// Captures README screenshots (desktop) and audits mobile responsiveness.
// Usage: node apps/server/test/e2e/capture.mjs <url> <shotsDir> <mobileDir>
import { chromium } from 'playwright';
const [url = 'https://krikbuzz.vercel.app', shots = 'docs/screenshots', mob = 'mobile-shots'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function open(viewport, mobile = false) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(6000); // let balls hydrate + a few live ticks land
  // instant scrolling + hide transient milestone toasts so shots are deterministic
  await page.addStyleTag({ content: 'html{scroll-behavior:auto!important} .fixed.bottom-5.right-5{display:none!important}' });
  return page;
}
async function shotAt(page, sel, file, offset = -110) {
  await page.evaluate(([s, o]) => { const el = document.querySelector(s); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + o); }, [sel, offset]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: file });
}

if (!process.env.MOBILE_ONLY) {
// ---- Desktop README shots ----
const d = await open({ width: 1440, height: 900 });
await d.evaluate(() => window.scrollTo(0, 0)); await d.waitForTimeout(1500);
await d.screenshot({ path: `${shots}/home.png`, fullPage: true, clip: { x: 0, y: 0, width: 1440, height: 900 }, timeout: 120000 });
// Section shots use a match with two full innings so graphs and wagon wheel are rich.
const pick = process.env.SHOT_MATCH || 'India W';
for (let i = 0; i < 8; i++) {
  if ((await d.locator('h1').innerText()).includes(pick)) break;
  await d.keyboard.press('ArrowRight');
  await d.waitForTimeout(2500);
}
await d.waitForTimeout(4000);
if (process.env.HOME_ONLY) { await browser.close(); process.exit(0); }
const el = async (sel, file) => { await d.locator(sel).scrollIntoViewIfNeeded(); await d.waitForTimeout(1500); await d.locator(sel).screenshot({ path: file, timeout: 120000 }); };
await el('#wagon-wheel', `${shots}/wagon-wheel-3d.png`);
await el('#graphs', `${shots}/graphs-scorecard.png`);
await d.click('[data-testid="graph-tab-bar"]');
await el('#graphs', `${shots}/graphs-bar.png`);
await el('#commentary', `${shots}/commentary-fanzone.png`);
await shotAt(d, '#fan-zone', `${shots}/sidebar-engage.png`, -400);
console.log('desktop shots done');
}

// ---- Mobile audit ----
if (!process.env.DESKTOP_ONLY)
for (const [w, h] of [[360, 780], [390, 844], [768, 1024]]) {
  const p = await open({ width: w, height: h }, true);
  const res = await p.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= vw + 1) continue;
      // skip if an ancestor clips/scrolls horizontally (intended carousels)
      let a = el.parentElement, clipped = false;
      while (a && a !== document.body) { const ox = getComputedStyle(a).overflowX; if (ox !== 'visible') { clipped = true; break; } a = a.parentElement; }
      if (!clipped) bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).slice(0, 60)} right=${Math.round(r.right)}`);
    }
    return { vw, scrollW: document.documentElement.scrollWidth, bad: bad.slice(0, 15) };
  });
  console.log(`\n[${w}px] scrollWidth=${res.scrollW} viewport=${res.vw} ${res.scrollW > res.vw ? 'HORIZONTAL OVERFLOW' : 'ok'}`);
  res.bad.forEach((b) => console.log('   overflow:', b));
  await p.screenshot({ path: `${mob}/m${w}-full.png`, fullPage: true, timeout: 120000 });
}
await browser.close();
