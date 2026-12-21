import WebSocket from 'ws';

const WS_URL = process.env.WS_URL ?? 'ws://localhost:8080/ws?matchId=demo&since=0';
const CLIENT_COUNT = Number(process.env.CLIENTS ?? 50);
const TIMEOUT_MS = Number(process.env.LOAD_TIMEOUT_MS ?? 15_000);

interface ReceivedBall {
  seq: number;
  receivedAt: number;
}

async function runLoadTest(): Promise<void> {
  console.log(`[load] opening ${CLIENT_COUNT} WS clients to ${WS_URL}`);
  const clients: WebSocket[] = [];
  const received = new Map<number, ReceivedBall[]>();
  const arrivalTimesBySeq = new Map<number, number[]>();

  let allConnectedAt = 0;

  const startPromises = Array.from({ length: CLIENT_COUNT }, (_, idx) => {
    received.set(idx, []);
    return new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      clients.push(ws);

      const t = setTimeout(() => reject(new Error(`Client ${idx} connect timeout`)), 8000);
      ws.once('open', () => {
        clearTimeout(t);
        resolve();
      });
      ws.once('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(String(data)) as { type?: string; seq?: number };
          if (msg.type === 'ball' && typeof msg.seq === 'number') {
            const now = Date.now();
            received.get(idx)!.push({ seq: msg.seq, receivedAt: now });
            // Only measure live fan-out spread for balls arriving AFTER all clients are connected
            if (allConnectedAt > 0 && now > allConnectedAt + 500) {
              const list = arrivalTimesBySeq.get(msg.seq) ?? [];
              list.push(now);
              arrivalTimesBySeq.set(msg.seq, list);
            }
          }
        } catch {
          // ignore non-JSON
        }
      });
    });
  });

  await Promise.all(startPromises);
  allConnectedAt = Date.now();
  console.log(`[load] all ${CLIENT_COUNT} clients connected, observing live fan-out for ${TIMEOUT_MS}ms...`);

  await new Promise((r) => setTimeout(r, TIMEOUT_MS));

  for (const ws of clients) ws.close();

  // Verify ordering & no duplicates per client
  let errors = 0;
  for (const [idx, list] of received) {
    for (let i = 1; i < list.length; i += 1) {
      if (list[i].seq <= list[i - 1].seq) {
        console.error(`[load] ordering/dup violation on client ${idx}: ${list[i - 1].seq} -> ${list[i].seq}`);
        errors += 1;
      }
    }
  }

  // Compute fan-out spread p99 across clients for each seq
  const spreads: number[] = [];
  for (const [seq, times] of arrivalTimesBySeq) {
    if (times.length === CLIENT_COUNT) {
      const min = Math.min(...times);
      const max = Math.max(...times);
      spreads.push(max - min);
      if (max - min > 1000) {
        console.error(`[load] seq ${seq} fan-out spread exceeded 1000ms: ${max - min}ms`);
        errors += 1;
      }
    }
  }

  spreads.sort((a, b) => a - b);
  const p99 = spreads.length > 0 ? spreads[Math.floor(spreads.length * 0.99)] : 0;
  console.log(`[load] observed ${spreads.length} full-fanout balls, p99 spread = ${p99}ms, errors = ${errors}`);

  if (errors > 0) process.exit(1);
}

runLoadTest().catch((err) => {
  console.error('[load] failed:', err);
  process.exit(1);
});
