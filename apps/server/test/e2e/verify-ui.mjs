import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const TARGET_URL = process.env.TARGET_URL ?? 'http://localhost:5173';
const FAN_EMAIL = process.env.SEED_FAN_EMAIL ?? 'fan@krikbuzz.dev';
const FAN_PASSWORD = process.env.SEED_FAN_PASSWORD ?? 'Fan@12345';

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

async function verifyAllMatches(page, label) {
  const tickerButtons = page.locator('[data-testid="ticker-matches"] button');
  const count = await tickerButtons.count();
  assert(count === 7, `[${label}] Expected 7 matches in ticker, got ${count}`);

  // Verify format counts: 2 T20, 2 TEST, 3 ODI
  await page.getByRole('tab', { name: 'T20', exact: true }).click();
  await page.waitForTimeout(200);
  const t20Count = await page.locator('[data-testid="ticker-matches"] button').count();
  assert(t20Count === 2, `[${label}] Expected 2 T20 matches, got ${t20Count}`);

  await page.getByRole('tab', { name: 'TEST', exact: true }).click();
  await page.waitForTimeout(200);
  const testCount = await page.locator('[data-testid="ticker-matches"] button').count();
  assert(testCount === 2, `[${label}] Expected 2 TEST matches, got ${testCount}`);
  const testText = await page.locator('[data-testid="ticker-matches"]').textContent();
  assert(testText?.includes('TEA BREAK'), `[${label}] Expected TEA BREAK badge on a TEST match`);

  await page.getByRole('tab', { name: 'ODI', exact: true }).click();
  await page.waitForTimeout(200);
  const odiCount = await page.locator('[data-testid="ticker-matches"] button').count();
  assert(odiCount === 3, `[${label}] Expected 3 ODI matches, got ${odiCount}`);

  await page.getByRole('tab', { name: 'ALL', exact: true }).click();
  await page.waitForTimeout(200);

  // Visit every match and verify scorecard loads with >0 batters and 0 duplicate names
  for (let i = 0; i < count; i += 1) {
    const btn = page.locator('[data-testid="ticker-matches"] button').nth(i);
    const shortText = (await btn.textContent())?.replace(/\s+/g, ' ').trim().slice(0, 32);
    await btn.click();
    // Wait until scorecard renders rows (after stale state clear)
    await page.waitForSelector('#scorecard table tbody tr', { timeout: 10000 });
    await page.waitForTimeout(350);

    const rows = await page
      .locator('#scorecard table')
      .first()
      .locator('tbody tr td:first-child span.font-semibold')
      .allTextContents();
    const cleaned = rows.map((r) => r.replace(/\*$/, '').trim());
    const dupes = cleaned.filter((name, idx) => cleaned.indexOf(name) !== idx);
    assert(cleaned.length > 0, `[${label}] Expected batter rows for ${shortText}`);
    assert(dupes.length === 0, `[${label}] Duplicate batters in ${shortText}: ${dupes.join(', ')}`);
    console.log(`  [${label}] match ${i + 1}/7 (${shortText}): ${cleaned.length} batters, 0 dupes`);
  }
}

async function run() {
  console.log(`\n[playwright] === VERIFYING ${TARGET_URL} ===`);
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
    if (req.failure()?.errorText !== 'net::ERR_ABORTED') {
      failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText})`);
    }
  });

  await page.goto(TARGET_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1200);

  // ---- PHASE 1: GUEST MODE ----
  console.log('\n--- GUEST MODE ---');
  assert((await page.title()).includes('Krikbuzz'), 'Unexpected title');
  assert((await page.getAttribute('link[rel="icon"]', 'href')) === '/favicon.svg', 'Missing /favicon.svg');
  assert((await page.locator('header svg').count()) > 0, 'Missing KrikbuzzLogo SVG');
  const heroBg = await page.evaluate(() => {
    const el = document.querySelector('.hero-backdrop');
    return el ? getComputedStyle(el).backgroundImage : '';
  });
  assert(heroBg.includes('hero-stadium.jpg'), 'Missing hero-stadium.jpg');
  console.log('  [GUEST] title, favicon, logo, and hero backdrop verified');

  // Capture crisp home page screenshot for README.md when running locally
  if (process.env.SAVE_SCREENSHOT) {
    fs.mkdirSync(path.dirname(process.env.SAVE_SCREENSHOT), { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: process.env.SAVE_SCREENSHOT, fullPage: false });
    console.log(`  [SHOT] saved home screenshot to ${process.env.SAVE_SCREENSHOT}`);
  }

  await verifyAllMatches(page, 'GUEST');

  // Guest clicking Ask sample question should open Sign-in dialog
  await page.locator('#ask-match button', { hasText: 'Who is the top scorer?' }).click();
  await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
  console.log('  [GUEST] Ask sample click opened Sign in modal cleanly');

  // ---- PHASE 2: LOGGED-IN MODE ----
  console.log('\n--- LOGGED-IN MODE ---');
  await page.locator('[role="dialog"] input[type="email"]').fill(FAN_EMAIL);
  await page.locator('[role="dialog"] input[type="password"]').fill(FAN_PASSWORD);
  await page.locator('[role="dialog"] button[type="submit"]').click();
  await page.waitForSelector('[aria-label="Sign out"]', { timeout: 10000 });
  console.log('  [AUTH] signed in as fan cleanly');

  await verifyAllMatches(page, 'AUTH');

  // Logged-in Ask the Match should return a verified KrikStat AI answer and reveal tools via the info button
  await page.locator('#ask-match button', { hasText: 'Who is the top scorer?' }).click();
  await page.waitForFunction(() => {
    const el = document.querySelector('#ask-match');
    return el && el.textContent && el.textContent.includes('Verified against live match data');
  }, { timeout: 15000 });
  const infoBtn = page.locator('#ask-match button[aria-label="Show how this answer was verified"]');
  await infoBtn.click();
  await page.waitForTimeout(200);
  const askText = await page.locator('#ask-match').textContent();
  assert(askText?.includes('get_top_scorer'), 'Expected tool citation after clicking info button');
  console.log('  [AUTH] KrikStat AI returned verified answer & info button revealed SQL tools');

  // Logged-in Prediction panel should NOT say "Sign in to Predict" and should show OPEN
  const predText = await page.locator('text=Over Prediction').locator('..').locator('..').textContent();
  assert(!predText?.includes('Sign in to Predict'), 'Expected authenticated prediction controls');
  assert(predText?.toLowerCase().includes('open'), `Expected OPEN prediction window, got: ${predText?.slice(0, 120)}`);
  console.log('  [AUTH] Prediction Panel active & OPEN for signed-in fan');

  // Verify LiveTicker slider arrow scrolls cleanly
  const nextBtn = page.locator('button[aria-label="Next matches"]');
  if (await nextBtn.isVisible() && await nextBtn.isEnabled()) {
    await nextBtn.click();
    await page.waitForTimeout(350);
    console.log('  [AUTH] LiveTicker slider Next button works');
  }

  // Verify Hero "Ask the Match" button scrolls cleanly below sticky header
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Ask the Match' }).click();
  await page.waitForTimeout(850);
  const scrollStats = await page.evaluate(() => {
    const hdr = document.querySelector('header')?.getBoundingClientRect();
    const ask = document.getElementById('ask-match')?.getBoundingClientRect();
    return { headerBottom: Math.round(hdr?.bottom ?? 0), askTop: Math.round(ask?.top ?? 0) };
  });
  assert(scrollStats.askTop >= scrollStats.headerBottom, `Ask card clipped under header: ${JSON.stringify(scrollStats)}`);
  console.log(`  [AUTH] Ask the Match scroll clearance verified (headerBottom=${scrollStats.headerBottom}, askTop=${scrollStats.askTop})`);

  // Verify Wagon Wheel zoom & pop-up modal
  await page.locator('button[aria-label="Expand wagon wheel"]').click();
  await page.waitForSelector('[aria-label="Expanded Wagon Wheel"]', { timeout: 5000 });
  await page.locator('[aria-label="Expanded Wagon Wheel"] button[aria-label="Zoom in wagon wheel"]').click();
  await page.waitForTimeout(200);
  const modalText = await page.locator('[aria-label="Expanded Wagon Wheel"]').textContent();
  assert(modalText?.includes('125%'), `Expected zoom 125% in Wagon Wheel popup, got ${modalText?.slice(0, 80)}`);
  await page.locator('button[aria-label="Close wagon wheel popup"]').click();
  console.log('  [AUTH] Wagon Wheel popup & zoom (125%) verified');

  // Logged-in mobile overflow check (360px)
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(300);
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  console.log(`  [AUTH] mobile viewport (360px) overflowX: ${overflowX}`);
  assert(!overflowX, 'Horizontal overflow detected at 360px');

  await browser.close();

  assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
  assert(failedRequests.length === 0, `Failed requests: ${failedRequests.join(' | ')}`);
  console.log(`\n✓ ${TARGET_URL}: GUEST + LOGGED-IN ALL CHECKS PASSED (0 console errors, 0 failed requests)!`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
