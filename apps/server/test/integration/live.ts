import WebSocket from 'ws';

const BASE = process.env.API_URL ?? 'http://localhost:8080';
const WS_BASE = process.env.WS_URL ?? 'ws://localhost:8080/ws';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function api(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers ?? {}),
    },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  return { status: res.status, body, headers: res.headers };
}

async function run() {
  console.log(`[integration] testing against ${BASE}`);

  // 1. Health & deep health
  const health = await api('/api/health');
  assert(health.status === 200 && health.body.status === 'ok', `GET /api/health failed: ${health.status}`);
  const deep = await api('/api/health/deep');
  assert(deep.status === 200 && deep.body.checks?.postgres === 'ok', `GET /api/health/deep failed: ${JSON.stringify(deep.body)}`);
  console.log('✓ health & deep health ok:', deep.body.checks);

  // 2. Login fan & admin
  const fanLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: process.env.SEED_FAN_EMAIL ?? 'fan@krikbuzz.dev', password: process.env.SEED_FAN_PASSWORD ?? 'Fan@12345' }),
  });
  assert(fanLogin.status === 200 && fanLogin.body.token, 'Fan login failed');
  const fanToken = fanLogin.body.token as string;

  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.dev', password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345' }),
  });
  assert(adminLogin.status === 200 && adminLogin.body.token, 'Admin login failed');
  const adminToken = adminLogin.body.token as string;
  console.log('✓ auth login (fan + admin) ok');

  // 3. RBAC: fan gets 403 on /simulate
  const fanSim = await api('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
  });
  assert(fanSim.status === 403, `Expected 403 for fan simulate, got ${fanSim.status}`);
  console.log('✓ RBAC 403 on fan /simulate ok');

  // 4. Signup new fresh user so prediction/chat tests are repeatable
  const uniq = Date.now();
  const signup = await api('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email: `it-${uniq}@krikbuzz.dev`,
      password: 'Password123!',
      name: `IT User ${uniq}`,
    }),
  });
  assert(signup.status === 201 && signup.body.user.role === 'fan', 'Signup failed or wrong role');
  const itToken = signup.body.token as string;
  console.log('✓ signup creates fan role ok');

  // 5. Prediction double-submit -> 201 then 409 already_predicted
  const farOver = 18;
  const p1 = await api('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${itToken}` },
    body: JSON.stringify({ innings: 1, over: farOver, bucket: '6-10' }),
  });
  if (p1.status === 201) {
    const p2 = await api('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${itToken}` },
      body: JSON.stringify({ innings: 1, over: farOver, bucket: '11+' }),
    });
    assert(p2.status === 409 && p2.body.error === 'already_predicted', `Expected 409 already_predicted, got ${p2.status} ${JSON.stringify(p2.body)}`);
    console.log('✓ prediction 201 + 409 already_predicted ok');
  } else {
    assert(p1.status === 409 && p1.body.error === 'over_locked', `Unexpected prediction status: ${p1.status}`);
    console.log('✓ prediction 409 over_locked ok');
  }

  // 6. Chat moderation (422) & rate limit (429 on >5 msgs/10s)
  const modBlock = await api('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${itToken}` },
    body: JSON.stringify({ text: 'Click here for free crypto giveaway!' }),
  });
  assert(modBlock.status === 422 && modBlock.body.error === 'message_blocked', `Expected 422 moderation block, got ${modBlock.status}`);
  console.log('✓ chat AI/blocklist moderation 422 ok');

  let got429 = false;
  for (let i = 0; i < 6; i += 1) {
    const r = await api('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${itToken}` },
      body: JSON.stringify({ text: `Great match! Cheer #${i}` }),
    });
    if (r.status === 429) got429 = true;
  }
  assert(got429, 'Expected 429 rate limit after exceeding 5 msgs / 10s');
  console.log('✓ chat rate limit 429 ok');

  // 7. Ask the Match (grounded answer + off-topic refusal)
  const askGood = await api('/api/matches/demo/ask', {
    method: 'POST',
    headers: { Authorization: `Bearer ${itToken}` },
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  assert(askGood.status === 200 && typeof askGood.body.answer === 'string' && askGood.body.sources.length > 0, `Ask failed: ${JSON.stringify(askGood.body)}`);

  const askRefuse = await api('/api/matches/demo/ask', {
    method: 'POST',
    headers: { Authorization: `Bearer ${itToken}` },
    body: JSON.stringify({ question: 'What is the weather in Tokyo tomorrow?' }),
  });
  assert(askRefuse.status === 200 && askRefuse.body.refused === true, `Expected off-topic refusal, got ${JSON.stringify(askRefuse.body)}`);
  console.log('✓ Ask the Match grounded SQL + refusal ok');

  // 8. Admin simulate endpoint returns 202
  const adminSim = await api('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(adminSim.status === 202, `Expected 202 for admin simulate, got ${adminSim.status}`);
  console.log('✓ admin /simulate 202 ok');

  // 9. WS replay with since=5 returns ordered balls > 5 with zero duplicates
  const replayed = await new Promise<number[]>((resolve, reject) => {
    const seqs: number[] = [];
    const ws = new WebSocket(`${WS_BASE}?matchId=demo&since=5`);
    const timer = setTimeout(() => {
      ws.close();
      resolve(seqs);
    }, 2000);
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as { type?: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        seqs.push(msg.seq);
      }
    });
  });
  assert(replayed.length > 0, 'Expected replayed balls over WS');
  assert(replayed[0] > 5, `Expected first replayed seq > 5, got ${replayed[0]}`);
  for (let i = 1; i < replayed.length; i += 1) {
    assert(replayed[i] > replayed[i - 1], `Out-of-order or duplicate WS seq: ${replayed[i - 1]} -> ${replayed[i]}`);
  }
  console.log(`✓ WS reconnect replay ok (${replayed.length} balls, seq ${replayed[0]}..${replayed[replayed.length - 1]})`);

  console.log('\nALL LIVE INTEGRATION CHECKS PASSED!');
}

run().catch((err) => {
  console.error('[integration] FAILED:', err);
  process.exit(1);
});
