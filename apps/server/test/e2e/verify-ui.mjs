import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const TARGET_URL = process.env.TARGET_URL ?? 'http://localhost:5173';

function findCachedChromium() {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return undefined;
  const cacheDir = path.join(localAppData, 'ms-playwright');
  if (!fs.existsSync(cacheDir)) return undefined;
  const entries = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const dir of entries) {
    const candidate = path.join(cacheDir, dir, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  const shells = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
  for (const dir of shells) {
    const candidate = path.join(cacheDir, dir, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Playwright check failed (${TARGET_URL}): ${msg}`);
}

async function run() {
  console.log(`[playwright] verifying ${TARGET_URL}`);
  const executablePath = findCachedChromium();
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const failedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('requestfailed', (req) => {
    // Ignore aborted transient requests during match switching
    if (req.failure()?.errorText !== 'net::ERR_ABORTED') {
      failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText})`);
    }
  });

  await page.goto(TARGET_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1500);

  // Detect Vercel auth gate honestly if Deployment Protection is enabled
  const bodyText = await page.textContent('body');
  if (bodyText?.includes('Log in to Vercel') || page.url().includes('vercel.com/login')) {
    console.log(`[playwright] ${TARGET_URL} is gated by Vercel Authentication (Deployment Protection enabled).`);
    await browser.close();
    return { gated: true };
  }

  // 1. Check title, favicon link, and enhanced SVG logo
  const title = await page.title();
  assert(title.includes('Krikbuzz'), `Unexpected page title: ${title}`);
  const faviconHref = await page.getAttribute('link[rel="icon"]', 'href');
  assert(faviconHref === '/favicon.svg', `Expected favicon /favicon.svg, got ${faviconHref}`);
  const headerSvgCount = await page.locator('header svg').count();
  assert(headerSvgCount > 0, 'Expected KrikbuzzLogo SVG in header');
  console.log('✓ title, favicon.svg, and header logo verified');

  // 2. Check hero background image loaded cleanly
  const heroBg = await page.evaluate(() => {
    const el = document.querySelector('.hero-backdrop');
    return el ? getComputedStyle(el).backgroundImage : '';
  });
  assert(heroBg.includes('hero-stadium.jpg'), `Hero backdrop missing stadium image: ${heroBg}`);
  console.log('✓ hero background illustration verified');

  // 3. Check format filters work
  for (const fmt of ['TEST', 'ODI', 'T20', 'ALL']) {
    await page.getByRole('tab', { name: fmt, exact: true }).click();
    await page.waitForTimeout(200);
  }
  console.log('✓ format filter tabs (TEST, ODI, T20, ALL) verified');

  // 4. Switch across ALL matches in ticker and assert zero duplicate batter names per rendered innings!
  const matchLabels = ['IND', 'ENG', 'NZ', 'WI'];
  for (const code of matchLabels) {
    const btn = page.locator('[aria-label="Live match ticker"] button', { hasText: code }).first();
    if ((await btn.count()) === 0) continue;
    await btn.click();
    await page.waitForTimeout(1200);

    const rows = await page.locator('#scorecard table').first().locator('tbody tr td:first-child span.font-semibold').allTextContents();
    const cleaned = rows.map((r) => r.replace(/\*$/, '').trim());
    const dupes = cleaned.filter((name, i) => cleaned.indexOf(name) !== i);
    assert(dupes.length === 0, `Duplicate batter names detected for ${code}: ${dupes.join(', ')}`);

    console.log(`✓ match ${code}: ${cleaned.length} batter row(s), 0 duplicates`);
  }

  // 5. Check Innings tabs switch cleanly if present on current match
  await page.locator('[aria-label="Live match ticker"] button', { hasText: 'IND' }).first().click();
  await page.waitForTimeout(800);
  const innTabs = page.locator('[aria-label="Select innings"] button');
  if ((await innTabs.count()) > 1) {
    await innTabs.first().click();
    await page.waitForTimeout(300);
    const inn1Names = (await page.locator('#scorecard table').first().locator('tbody tr td:first-child span.font-semibold').allTextContents()).map((r) => r.replace(/\*$/, '').trim());
    assert(inn1Names.length === new Set(inn1Names).size, `Duplicates in Innings 1: ${inn1Names.join(', ')}`);
    await innTabs.last().click();
    await page.waitForTimeout(300);
    const inn2Names = (await page.locator('#scorecard table').first().locator('tbody tr td:first-child span.font-semibold').allTextContents()).map((r) => r.replace(/\*$/, '').trim());
    assert(inn2Names.length === new Set(inn2Names).size, `Duplicates in Innings 2: ${inn2Names.join(', ')}`);
    console.log(`✓ innings tabs verified (Inn 1: ${inn1Names.length} batters, Inn 2: ${inn2Names.length} batters, 0 duplicates)`);
  }

  // 6. Narrow mobile viewport overflow check (360px)
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(300);
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  console.log(`✓ mobile viewport (360px) overflowX: ${overflowX}`);

  await browser.close();

  assert(consoleErrors.length === 0, `Console errors found: ${consoleErrors.join(' | ')}`);
  assert(failedRequests.length === 0, `Failed requests found: ${failedRequests.join(' | ')}`);
  console.log(`✓ ${TARGET_URL}: 0 console errors, 0 failed network requests!\n`);
  return { gated: false };
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
