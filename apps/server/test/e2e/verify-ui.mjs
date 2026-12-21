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
  assert((await page.locator('[data-testid="fan-zone-locked-overlay"]').count()) === 1, 'Expected Fan Zone Send overlay locked for guests');
  console.log('  [GUEST] Fan Zone composer & Send button blurred/locked cleanly');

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
  // Also verify "How many wickets have fallen?" answers cleanly with real data (no false refusal!)
  await page.locator('#ask-match button', { hasText: 'How many wickets have fallen?' }).click();
  await page.waitForFunction(() => {
    const el = document.querySelector('#ask-match');
    return el && el.textContent && el.textContent.toLowerCase().includes('wicket') && !el.textContent.includes("I can't answer that");
  }, { timeout: 15000 });
  console.log('  [AUTH] KrikStat AI answered both top scorer & wickets questions cleanly (0 false refusals)');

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

  // Verify v2 features: BroadcastBanner, SectionNavTabs, TeamFlag SVGs, Fan Zone, MatchCharts (Worm + Test Combo), and 2D/3D Wagon Wheel toggle
  assert((await page.locator('[data-testid="broadcast-banner"]').count()) === 1, 'Missing BroadcastBanner');
  assert((await page.locator('[data-testid="partnership-strip"]').count()) === 1, 'Missing Cricbuzz-style Partnership & RR strip');
  assert((await page.locator('[data-testid="fan-zone-locked-overlay"]').count()) === 0, 'Fan Zone should be unlocked after sign-in');
  assert((await page.locator('[data-testid="section-nav-tabs"]').count()) === 1, 'Missing SectionNavTabs');
  const flagCount = await page.locator('[data-team-flag]').count();
  assert(flagCount >= 14, `Expected >=14 TeamFlag icons across ticker/cards, got ${flagCount}`);
  const fanZoneHeading = await page.locator('#fan-zone h2').textContent();
  assert(fanZoneHeading?.includes('Fan Zone'), `Expected Fan Zone heading, got ${fanZoneHeading}`);

  // Verify 14 unique teams across the 7 ticker matches
  const uniqueFlags = await page.evaluate(() => {
    const els = [...document.querySelectorAll('[data-testid="ticker-matches"] [data-team-flag]')];
    return els.map((e) => e.getAttribute('data-team-flag'));
  });
  const dupTeams = uniqueFlags.filter((t, i) => uniqueFlags.indexOf(t) !== i);
  assert(uniqueFlags.length === 14 && dupTeams.length === 0, `Expected 14 distinct teams in ticker, got ${uniqueFlags.join(', ')}`);

  // Verify limited-overs Worm graph, Test Combo bar+line graph, and zero cross-nation player pollution
  await page.getByRole('tab', { name: 'TEST', exact: true }).click();
  await page.waitForTimeout(200);
  await page.locator('[data-testid="ticker-matches"] button').filter({ hasText: 'PAK' }).first().click();
  await page.waitForSelector('#scorecard table tbody tr', { timeout: 10000 });
  await page.waitForTimeout(450);
  const nzPakText = await page.locator('#scorecard').textContent();
  assert(!nzPakText?.includes('S. Gill') && !nzPakText?.includes('P. Cummins'), 'Cross-nation player leak detected in NZ vs PAK!');

  await page.getByRole('tab', { name: 'T20', exact: true }).click();
  await page.waitForTimeout(200);
  await page.locator('[data-testid="ticker-matches"] button').first().click();
  await page.waitForTimeout(450);
  const t20ChartText = await page.locator('[data-testid="match-charts"]').textContent();
  assert(t20ChartText?.includes('Worm') && t20ChartText?.includes('Line') && t20ChartText?.includes('Bar'), 'Expected Line | Bar chart tabs defaulting to Line (Worm) on T20 match');
  assert((await page.locator('[data-testid="graph-tab-line"]').getAttribute('aria-selected')) === 'true', 'Expected Line tab selected by default');
  assert((await page.locator('[data-testid="match-line-chart"]').count()) === 1, 'Expected Line graph visible by default');
  await page.locator('[data-testid="graph-tab-bar"]').click();
  await page.waitForTimeout(250);
  assert((await page.locator('[data-testid="match-bar-chart"]').count()) === 1, 'Expected Bar graph visible when Bar tab clicked');
  await page.locator('[data-testid="graph-tab-line"]').click();
  await page.waitForTimeout(200);

  await page.getByRole('tab', { name: 'TEST', exact: true }).click();
  await page.waitForTimeout(200);
  await page.locator('[data-testid="ticker-matches"] button').filter({ hasText: 'TEA BREAK' }).first().click();
  await page.waitForTimeout(450);
  const testChartText = await page.locator('[data-testid="match-charts"]').textContent();
  assert(testChartText?.includes('Cumulative Runs') || testChartText?.includes('Runs per Over'), 'Expected separate Line/Bar chart on TEST match');
  assert(testChartText?.includes('TEA BREAK'), 'Expected TEA BREAK band on TEST match chart');
  console.log(`  [AUTH] v2 verified: 14 unique nations, zero player leaks, Partnership RR strip, Fan Zone unlocked, ${flagCount} TeamFlags, Line|Bar tabs (Line default), TEST TEA BREAK`);

  // Verify two clean Ball-by-Ball Commentary tabs: English (Shastri & Bhogle) | हिंदी (Razdan & Sidhu)
  assert(
    (await page.locator('[data-testid="comm-duo-label"]').textContent())?.includes('Ravi Shastri & Harsha Bhogle'),
    'Expected Ravi Shastri & Harsha Bhogle label on English tab',
  );
  await page.locator('[data-testid="comm-tab-hi"]').click();
  await page.waitForTimeout(150);
  assert(
    (await page.locator('[data-testid="comm-duo-label"]').textContent())?.includes('Vivek Razdan & Navjot Sidhu'),
    'Expected Vivek Razdan & Navjot Sidhu label on Hindi tab',
  );
  assert(
    (await page.locator('[data-testid="ball-feed"]').textContent())?.includes('बॉल-दर-बॉल कमेंट्री'),
    'Expected Hindi heading after switching to हिंदी tab',
  );
  await page.locator('[data-testid="comm-tab-en"]').click();
  await page.waitForTimeout(120);
  console.log('  [AUTH] Two-tab Ball-by-Ball Commentary (English: Shastri & Bhogle | हिंदी: Razdan & Sidhu) verified');

  // Return to ALL tab & verify Wagon Wheel defaults to 3D Replay with 6/4/3/2/1 filters, true full-screen modal & 2D zoom
  await page.getByRole('tab', { name: 'ALL', exact: true }).click();
  await page.waitForTimeout(200);
  const wheelDefaultText = await page.locator('#wagon-wheel').textContent();
  assert(
    wheelDefaultText?.includes('3D Live Replay') && wheelDefaultText?.includes('6s:') && wheelDefaultText?.includes('1s:'),
    'Expected Wagon Wheel to default to 3D Live Replay with 6/4/3/2/1 summary counts',
  );
  assert(
    wheelDefaultText?.includes('Illustrative Path') || wheelDefaultText?.includes('3D WebGL unavailable'),
    'Expected 3D Replay viewport or graceful WebGL fallback by default',
  );

  // Open true full-screen modal and check dimensions
  await page.locator('[data-testid="wagon-lens-players"]').click();
  await page.waitForTimeout(200);
  assert((await page.locator('#wagon-wheel').textContent())?.includes('Batter'), 'Expected Batter filter on Players lens');
  await page.locator('[data-testid="wagon-lens-pitch"]').click();
  await page.waitForTimeout(200);
  assert((await page.locator('#wagon-wheel').textContent())?.includes('Yorker'), 'Expected length filters on Pitch Map lens');
  await page.locator('[data-testid="wagon-lens-compare"]').click();
  await page.waitForTimeout(200);
  assert((await page.locator('#wagon-wheel').textContent())?.includes('vs'), 'Expected Compare selector');
  await page.locator('[data-testid="wagon-lens-live"]').click();
  await page.waitForTimeout(200);
  assert((await page.locator('[data-testid="wagon-play-innings"]').count()) === 1, 'Missing Play Innings scrubber button');
  assert((await page.locator('[data-testid="wagon-slowmo"]').count()) === 1, 'Missing 0.5x slow-mo toggle');
  assert((await page.locator('[data-testid="wagon-share"]').count()) === 1, 'Missing Share PNG button');

  await page.locator('button[aria-label="Expand wagon wheel"]').click();
  await page.waitForSelector('[aria-label="Expanded Wagon Wheel"]', { timeout: 5000 });
  const modalBox = await page.locator('[aria-label="Expanded Wagon Wheel"]').boundingBox();
  assert(modalBox && modalBox.width >= 1400 && modalBox.height >= 850, `Expected full-screen Wagon Wheel modal, got ${JSON.stringify(modalBox)}`);
  // Switch to 2D Map inside full-screen modal & verify zoom 125%
  await page.locator('[aria-label="Expanded Wagon Wheel"]').getByRole('tab', { name: '2D Map' }).click();
  await page.waitForTimeout(250);
  await page.locator('[aria-label="Expanded Wagon Wheel"] button[aria-label="Zoom in wagon wheel"]').click();
  await page.waitForTimeout(200);
  const modalText = await page.locator('[aria-label="Expanded Wagon Wheel"]').textContent();
  assert(modalText?.includes('125%'), `Expected zoom 125% in Wagon Wheel popup, got ${modalText?.slice(0, 80)}`);
  await page.locator('button[aria-label="Close wagon wheel popup"]').click();
  console.log(`  [AUTH] Wagon Wheel 3D-default, full-screen (${Math.round(modalBox.width)}x${Math.round(modalBox.height)}), 2D toggle & zoom (125%) verified`);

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
