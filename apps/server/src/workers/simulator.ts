import { config } from '../config.js';
import { withTx } from '../infra/db/tx.js';
import { publish } from '../infra/bus.js';
import { cacheBallAfterCommit, clearBallCache, getLastPublishedSeq, setScoreboardCache } from '../infra/cache.js';
import { xadd, STREAM_BALLS } from '../infra/queue.js';
import { createLeaderLock } from '../infra/lock.js';
import { getBallsSince, formatBallWire, getMatchById, listMatches } from '../infra/repos/balls.js';
import { applyBall, initialScoreState, type ScoreSnapshot } from '../domain/scoreboard.js';
import { overOf, ballInOverOf, type ExtraType } from '../domain/overs.js';

interface MatchLineups {
  teamA: string[];
  teamB: string[];
  teamABowlers: string[];
  teamBBowlers: string[];
  keeperA: string;
  keeperB: string;
}

const DEFAULT_LINEUP: MatchLineups = {
  teamA: ['R. Sharma', 'S. Gill', 'V. Kohli', 'S. Yadav', 'H. Pandya', 'R. Jadeja', 'K.L. Rahul', 'J. Bumrah', 'M. Siraj', 'K. Yadav', 'A. Singh'],
  teamABowlers: ['J. Bumrah', 'M. Siraj', 'A. Singh', 'H. Pandya', 'K. Yadav'],
  teamB: ['T. Head', 'D. Warner', 'M. Marsh', 'G. Maxwell', 'M. Stoinis', 'T. David', 'J. Inglis', 'P. Cummins', 'M. Starc', 'A. Zampa', 'J. Hazlewood'],
  teamBBowlers: ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'G. Maxwell'],
  keeperA: 'Rahul',
  keeperB: 'Inglis',
};

export const MATCH_LINEUPS: Record<string, MatchLineups> = {
  demo: DEFAULT_LINEUP,
  'ind-sa-t20': {
    // India Women vs South Africa Women T20I series (Dec 22-30)
    teamA: ['S. Verma', 'S. Mandhana', 'J. Rodrigues', 'H. Kaur', 'D. Sharma', 'R. Ghosh', 'P. Vastrakar', 'S. Rana', 'R. Yadav', 'R. Singh', 'S. Patil'],
    teamABowlers: ['R. Singh', 'P. Vastrakar', 'D. Sharma', 'R. Yadav', 'S. Patil'],
    teamB: ['L. Wolvaardt', 'T. Brits', 'M. Kapp', 'S. Luus', 'A. Bosch', 'C. Tryon', 'N. de Klerk', 'S. Jafta', 'A. Khaka', 'N. Mlaba', 'T. Sekhukhune'],
    teamBBowlers: ['M. Kapp', 'A. Khaka', 'N. Mlaba', 'N. de Klerk', 'T. Sekhukhune'],
    keeperA: 'Ghosh',
    keeperB: 'Jafta',
  },
  'nz-aus-test': {
    // New Zealand in Australia - 3rd Test at MCG (Dec 26)
    teamA: ['T. Latham', 'D. Conway', 'K. Williamson', 'R. Ravindra', 'D. Mitchell', 'T. Blundell', 'G. Phillips', 'M. Santner', 'T. Southee', 'M. Henry', "W. O'Rourke"],
    teamABowlers: ['T. Southee', 'M. Henry', "W. O'Rourke", 'M. Santner', 'G. Phillips'],
    teamB: ['U. Khawaja', 'S. Konstas', 'M. Labuschagne', 'S. Smith', 'T. Head', 'A. Carey', 'P. Cummins', 'M. Starc', 'N. Lyon', 'S. Boland', 'J. Hazlewood'],
    teamBBowlers: ['P. Cummins', 'M. Starc', 'J. Hazlewood', 'N. Lyon', 'S. Boland'],
    keeperA: 'Blundell',
    keeperB: 'Carey',
  },
  'eng-sa-test': {
    // England in South Africa - Boxing Day 2nd Test at Centurion (Dec 26)
    teamA: ['Z. Crawley', 'B. Duckett', 'O. Pope', 'J. Root', 'H. Brook', 'B. Stokes', 'J. Smith', 'C. Woakes', 'G. Atkinson', 'M. Wood', 'S. Bashir'],
    teamABowlers: ['M. Wood', 'C. Woakes', 'G. Atkinson', 'S. Bashir', 'B. Stokes'],
    teamB: ['T. Bavuma', 'A. Markram', 'T. de Zorzi', 'D. Bedingham', 'T. Stubbs', 'K. Verreynne', 'M. Jansen', 'K. Maharaj', 'K. Rabada', 'A. Nortje', 'L. Ngidi'],
    teamBBowlers: ['K. Rabada', 'M. Jansen', 'A. Nortje', 'K. Maharaj', 'L. Ngidi'],
    keeperA: 'Smith',
    keeperB: 'Verreynne',
  },
  'sl-nz-odi': {
    // Sri Lanka in New Zealand - 1st ODI (Jan 16)
    teamA: ['P. Nissanka', 'K. Mendis', 'C. Asalanka', 'K. Perera', 'D. de Silva', 'D. Shanaka', 'W. Hasaranga', 'M. Theekshana', 'D. Chameera', 'M. Pathirana', 'D. Wellalage'],
    teamABowlers: ['W. Hasaranga', 'M. Pathirana', 'M. Theekshana', 'D. Chameera', 'D. Shanaka'],
    teamB: ['W. Young', 'H. Nicholls', 'M. Chapman', 'G. Phillips', 'M. Bracewell', 'M. Hay', 'J. Neesham', 'I. Sodhi', 'L. Ferguson', 'B. Sears', 'J. Duffy'],
    teamBBowlers: ['L. Ferguson', 'B. Sears', 'J. Duffy', 'I. Sodhi', 'M. Bracewell'],
    keeperA: 'Mendis',
    keeperB: 'Hay',
  },
  'ban-afg-odi': {
    teamA: ['T. Hasan', 'L. Das', 'N. Shanto', 'T. Hridoy', 'M. Rahim', 'M. Riyad', 'M. Miraz', 'T. Ahmed', 'M. Rahman', 'S. Islam', 'T. Sakib'],
    teamABowlers: ['T. Ahmed', 'M. Rahman', 'M. Miraz', 'S. Islam', 'T. Sakib'],
    teamB: ['R. Gurbaz', 'I. Zadran', 'R. Shah', 'H. Shahidi', 'A. Omarzai', 'M. Nabi', 'G. Naib', 'R. Khan', 'N. Ahmad', 'F. Farooqi', 'M. Ur Rahman'],
    teamBBowlers: ['F. Farooqi', 'R. Khan', 'M. Nabi', 'N. Ahmad', 'A. Omarzai'],
    keeperA: 'Litton',
    keeperB: 'Gurbaz',
  },
  'ire-zim-odi': {
    teamA: ['P. Stirling', 'A. Balbirnie', 'H. Tector', 'L. Tucker', 'C. Campher', 'G. Dockrell', 'M. Adair', 'A. McBrine', 'J. Little', 'C. Young', 'B. White'],
    teamABowlers: ['M. Adair', 'J. Little', 'C. Young', 'A. McBrine', 'C. Campher'],
    teamB: ['C. Ervine', 'S. Williams', 'S. Raza', 'R. Burl', 'B. Bennett', 'C. Madande', 'L. Jongwe', 'W. Masakadza', 'R. Ngarava', 'B. Muzarabani', 'T. Chatara'],
    teamBBowlers: ['B. Muzarabani', 'R. Ngarava', 'T. Chatara', 'S. Raza', 'W. Masakadza'],
    keeperA: 'Tucker',
    keeperB: 'Madande',
  },
};

export function getLineupsForMatch(matchId: string): MatchLineups {
  return MATCH_LINEUPS[matchId] ?? DEFAULT_LINEUP;
}

const SHOT_ZONES = ['cover', 'extra-cover', 'mid-off', 'mid-on', 'mid-wicket', 'long-on', 'long-off', 'deep-square', 'fine-leg', 'third-man', 'point'];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateDelivery(
  matchId: string,
  score: ScoreSnapshot,
  innings: number,
  legalBallsBefore: number,
  dismissedSet: Set<string>,
) {
  const roll = Math.random();
  let runsBat = 0;
  let extras = 0;
  let extraType: ExtraType = null;
  let isWicket = false;
  let dismissal: string | null = null;

  const lineups = getLineupsForMatch(matchId);
  const batters = innings === 2 ? lineups.teamB : lineups.teamA;
  const bowlers = innings === 2 ? lineups.teamABowlers : lineups.teamBBowlers;
  const fieldingKeeper = innings === 2 ? lineups.keeperA : lineups.keeperB;
  const dismissals = [`c ${fieldingKeeper} b`, 'b', 'lbw b', 'c mid-off b', 'c deep square b'];

  // Select batting pair strictly from batters NOT yet dismissed in this innings
  const activeBatters = batters.filter((b) => !dismissedSet.has(b));
  const strikerPool = activeBatters.slice(0, 2);
  const batter =
    strikerPool.length > 0
      ? strikerPool[legalBallsBefore % strikerPool.length]
      : batters[batters.length - 1];
  const bowler = bowlers[Math.floor(legalBallsBefore / 6) % bowlers.length];

  // Authentic international scoring distribution (~8.3-9.2 RR in T20)
  if (roll < 0.042 && activeBatters.length > 0) {
    isWicket = true;
    dismissal = `${pickRandom(dismissals)} ${bowler}`;
  } else if (roll < 0.072) {
    extraType = 'wd';
    extras = 1;
  } else if (roll < 0.082) {
    extraType = 'nb';
    extras = 1;
    runsBat = Math.random() < 0.2 ? 4 : Math.random() < 0.5 ? 1 : 0;
  } else if (roll < 0.40) {
    runsBat = 0;
  } else if (roll < 0.74) {
    runsBat = 1;
  } else if (roll < 0.84) {
    runsBat = 2;
  } else if (roll < 0.95) {
    runsBat = 4;
  } else {
    runsBat = 6;
  }

  const isLegal = extraType !== 'wd' && extraType !== 'nb';
  const overNo = overOf(legalBallsBefore);
  const ballInOver = ballInOverOf(legalBallsBefore, isLegal);
  const shotZone = extraType === 'wd' ? 'wide' : pickRandom(SHOT_ZONES);

  return {
    innings,
    overNo,
    ballInOver,
    isLegal,
    batter,
    bowler,
    runsBat,
    extras,
    extraType,
    isWicket,
    dismissal,
    shotZone,
  };
}

/**
 * Commits a single simulated ball inside one ACID transaction:
 *   FOR UPDATE lock on matches -> INSERT balls -> UPDATE matches score/next_seq -> lock/complete overs -> COMMIT
 * Then publishes write-after-commit to Redis pub/sub, ZSET cache, and stream:balls.
 */
export async function simulateOneBallDetailed(matchId: string, minIntervalMs = 0) {
  const result = await withTx(async (client) => {
    const matchRes = await client.query<{
      id: string;
      format: 'TEST' | 'ODI' | 'T20';
      next_seq: number;
      score_snapshot: ScoreSnapshot | null;
      total_overs: number;
      status: string;
    }>(
      `SELECT id, format, next_seq, score_snapshot, total_overs, status
       FROM matches WHERE id = $1 FOR UPDATE`,
      [matchId],
    );

    const match = matchRes.rows[0];
    if (!match) return null;

    // Atomic cross-isolate rate guard inside the FOR UPDATE lock
    if (minIntervalMs > 0) {
      const ageRes = await client.query<{ age_ms: number | null }>(
        `SELECT EXTRACT(EPOCH FROM (now() - MAX(created_at))) * 1000 AS age_ms
         FROM balls WHERE match_id = $1`,
        [matchId],
      );
      const ageMs = ageRes.rows[0]?.age_ms;
      if (ageMs !== null && ageMs !== undefined && ageMs < minIntervalMs) {
        return null;
      }
    }

    const currentScore =
      match.score_snapshot && typeof match.score_snapshot.runs === 'number'
        ? match.score_snapshot
        : initialScoreState(1);

    const maxLegalBalls = match.total_overs * 6;
    let innings = currentScore.innings || 1;
    let workingScore = currentScore;
    let didReset = false;

    // Fetch Innings 1 total runs when in a limited-overs chase so we strictly enforce cricket target rules
    let inn1Runs: number | null = null;
    if (innings === 2 && match.format !== 'TEST') {
      const inn1Res = await client.query<{ runs: number }>(
        `SELECT COALESCE(SUM(runs_bat + extras), 0)::int AS runs
         FROM balls
         WHERE match_id = $1 AND innings = 1`,
        [matchId],
      );
      inn1Runs = inn1Res.rows[0]?.runs ?? 0;
    }

    const alreadyChased =
      innings === 2 && match.format !== 'TEST' && inn1Runs !== null && workingScore.runs > inn1Runs;

    // Reset to next innings or loop demo forever when match completes (overs, all out, or target chased)
    if (workingScore.legalBalls >= maxLegalBalls || workingScore.wickets >= 10 || alreadyChased) {
      if (innings === 1) {
        innings = 2;
        workingScore = initialScoreState(2);
        inn1Runs = currentScore.runs;
      } else if (matchId === config.demoMatchId) {
        // Always-live demo match: loop to a fresh match while keeping `seq` strictly increasing forever!
        await client.query(`DELETE FROM balls WHERE match_id = $1`, [matchId]);
        await client.query(`DELETE FROM commentary WHERE match_id = $1`, [matchId]);
        await client.query(`DELETE FROM overs WHERE match_id = $1`, [matchId]);
        await client.query(`DELETE FROM over_results WHERE match_id = $1`, [matchId]);
        await client.query(`DELETE FROM innings_summaries WHERE match_id = $1`, [matchId]);
        await client.query(
          `UPDATE matches SET score_snapshot = $2, status = 'live' WHERE id = $1`,
          [matchId, JSON.stringify(initialScoreState(1))],
        );
        innings = 1;
        workingScore = initialScoreState(1);
        inn1Runs = null;
        didReset = true;
      } else {
        // Non-demo match complete; stop adding balls
        await client.query(`UPDATE matches SET status = 'completed' WHERE id = $1`, [matchId]);
        return null;
      }
    }

    const dismissedRes = await client.query<{ batter: string }>(
      `SELECT DISTINCT batter FROM balls
       WHERE match_id = $1 AND innings = $2 AND is_wicket = true`,
      [matchId, innings],
    );
    const dismissedSet = new Set(dismissedRes.rows.map((r) => r.batter));

    const delivery = generateDelivery(
      matchId,
      workingScore,
      innings,
      workingScore.legalBalls,
      dismissedSet,
    );
    const nextScore = applyBall(workingScore, {
      innings: delivery.innings,
      runsBat: delivery.runsBat,
      extras: delivery.extras,
      isLegal: delivery.isLegal,
      isWicket: delivery.isWicket,
    });

    // Self-heal: if next_seq ever lags the ball log (e.g. a re-seed raced the simulator),
    // every INSERT would hit UNIQUE(match_id, seq) forever and freeze the match. Safe under FOR UPDATE.
    const maxSeqRes = await client.query<{ max_seq: number }>(
      `SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM balls WHERE match_id = $1`,
      [matchId],
    );
    const seq = Math.max(match.next_seq, (maxSeqRes.rows[0]?.max_seq ?? 0) + 1);
    const insertRes = await client.query(
      `INSERT INTO balls (
         match_id, seq, innings, over_no, ball_in_over, is_legal,
         batter, bowler, runs_bat, extras, extra_type, is_wicket, dismissal, shot_zone
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING id, match_id, seq, innings, over_no, ball_in_over, is_legal,
                 batter, bowler, runs_bat, extras, extra_type, is_wicket, dismissal, shot_zone, created_at`,
      [
        matchId,
        seq,
        delivery.innings,
        delivery.overNo,
        delivery.ballInOver,
        delivery.isLegal,
        delivery.batter,
        delivery.bowler,
        delivery.runsBat,
        delivery.extras,
        delivery.extraType,
        delivery.isWicket,
        delivery.dismissal,
        delivery.shotZone,
      ],
    );

    const ballRow = insertRes.rows[0];
    const chasedTarget =
      innings === 2 && match.format !== 'TEST' && inn1Runs !== null && nextScore.runs > inn1Runs;
    const isInningsEnd =
      nextScore.legalBalls >= maxLegalBalls || nextScore.wickets >= 10 || chasedTarget;

    await client.query(
      `UPDATE matches
       SET next_seq = $1, score_snapshot = $2, status = $3
       WHERE id = $4`,
      [
        seq + 1,
        JSON.stringify(nextScore),
        isInningsEnd && innings === 2 && matchId !== config.demoMatchId ? 'completed' : 'live',
        matchId,
      ],
    );

    let overTransition: { over: number; status: 'open' | 'locked' | 'completed' } | null = null;

    if (delivery.isLegal) {
      // First legal ball locks the over; 6th legal ball completes it and opens the next over
      if (delivery.ballInOver === 1) {
        await client.query(
          `INSERT INTO overs (match_id, innings, over_no, status)
           VALUES ($1, $2, $3, 'locked')
           ON CONFLICT (match_id, innings, over_no) DO UPDATE SET status = 'locked'`,
          [matchId, delivery.innings, delivery.overNo],
        );
        overTransition = { over: delivery.overNo, status: 'locked' };
      } else if (delivery.ballInOver === 6 || isInningsEnd) {
        await client.query(
          `INSERT INTO overs (match_id, innings, over_no, status)
           VALUES ($1, $2, $3, 'completed')
           ON CONFLICT (match_id, innings, over_no) DO UPDATE SET status = 'completed'`,
          [matchId, delivery.innings, delivery.overNo],
        );
        if (!isInningsEnd) {
          await client.query(
            `INSERT INTO overs (match_id, innings, over_no, status)
             VALUES ($1, $2, $3, 'open')
             ON CONFLICT (match_id, innings, over_no) DO NOTHING`,
            [matchId, delivery.innings, delivery.overNo + 1],
          );
        }
        overTransition = { over: delivery.overNo, status: 'completed' };
      }
    }

    return {
      ballRow,
      score: nextScore,
      overTransition,
      isOverComplete: delivery.isLegal && (delivery.ballInOver === 6 || isInningsEnd),
      isInningsEnd,
      didReset,
    };
  });

  if (!result) return null;

  const wire = formatBallWire(result.ballRow, result.score);
  return {
    wire,
    isOverComplete: result.isOverComplete,
    isInningsEnd: result.isInningsEnd,
    didReset: result.didReset,
    result,
  };
}

export async function simulateOneBall(matchId: string) {
  const res = await simulateOneBallDetailed(matchId);
  if (!res) return null;
  const { wire, result, didReset } = res;

  if (didReset) {
    // Clear stale Redis replay balls & notify connected clients before publishing the fresh match's ball 1
    await Promise.all([
      clearBallCache(matchId),
      publish(`match:${matchId}`, { type: 'reset', matchId }),
    ]);
  }

  // Write-after-commit: cache, pub/sub, and stream
  await Promise.all([
    cacheBallAfterCommit(matchId, wire),
    setScoreboardCache(matchId, result.score),
    publish(`match:${matchId}`, wire),
    xadd(STREAM_BALLS, {
      matchId,
      seq: wire.seq,
      innings: wire.innings,
      over: wire.over,
      ball: wire.ball,
      runs: wire.runs,
      extras: wire.extras,
      extraType: wire.extraType,
      isLegal: wire.isLegal,
      wicket: wire.wicket,
      dismissal: wire.dismissal,
      shotZone: wire.shotZone,
      batter: wire.batter,
      bowler: wire.bowler,
      score: result.score,
      isOverComplete: result.isOverComplete,
      isInningsEnd: result.isInningsEnd,
    }),
  ]);

  if (result.overTransition) {
    await publish(`match:${matchId}`, {
      type: 'over',
      matchId,
      innings: wire.innings,
      over: result.overTransition.over,
      status: result.overTransition.status,
    });
  }

  return wire;
}

/**
 * Startup reconciler: republishes any balls committed in Postgres after `redis:last_published:{match}`.
 */
export async function reconcileMissedPublishes(matchId: string): Promise<void> {
  try {
    const lastPub = await getLastPublishedSeq(matchId);
    const match = await getMatchById(matchId);
    if (!match || lastPub <= 0) return;
    const missed = await getBallsSince(matchId, lastPub, 100);
    for (const row of missed) {
      const wire = formatBallWire(row, match.score_snapshot);
      await cacheBallAfterCommit(matchId, wire);
      await publish(`match:${matchId}`, wire);
    }
    if (missed.length > 0) {
      console.log(`[simulator] reconciled ${missed.length} unpublished ball(s) for ${matchId}`);
    }
  } catch (err) {
    console.warn('[simulator] reconciler warning:', (err as Error).message);
  }
}

export function startSimulatorWorker(): () => Promise<void> {
  const lock = createLeaderLock(`lock:simulator:${config.demoMatchId}`, 10_000);
  let stopped = false;
  let isLeader = false;
  let simTimer: NodeJS.Timeout | null = null;

  const renewTimer = setInterval(async () => {
    if (stopped) return;
    if (isLeader) {
      isLeader = await lock.renew();
    } else {
      isLeader = await lock.acquire();
      if (isLeader) {
        console.log('[simulator] acquired leader lock');
        await reconcileMissedPublishes(config.demoMatchId);
      }
    }
  }, 4_000);
  renewTimer.unref();

  const init = async () => {
    isLeader = await lock.acquire();
    if (isLeader) {
      console.log('[simulator] starting as leader');
      await reconcileMissedPublishes(config.demoMatchId);
    } else {
      console.log('[simulator] standing by (another leader holds lock)');
    }

    if (!config.simulatorEnabled) return;

    let roundRobinIdx = 0;
    const tick = async () => {
      if (stopped) return;
      if (isLeader) {
        try {
          // Rotate across ALL active live matches that are NOT on a break (e.g., skip TEA BREAK)
          const matches = await listMatches();
          const activeIds = matches
            .filter((m) => m.status === 'live' && !m.session_note)
            .map((m) => m.id);
          if (activeIds.length > 0) {
            const targetId = activeIds[roundRobinIdx % activeIds.length];
            roundRobinIdx += 1;
            await simulateOneBall(targetId);
          }
        } catch (err) {
          console.warn('[simulator] tick failed (retrying):', (err as Error).message);
        }
      }
      if (!stopped) {
        simTimer = setTimeout(tick, config.simulatorIntervalMs);
        simTimer.unref();
      }
    };

    simTimer = setTimeout(tick, 1500);
    simTimer.unref();
  };

  void init();

  return async () => {
    stopped = true;
    clearInterval(renewTimer);
    if (simTimer) clearTimeout(simTimer);
    if (isLeader) await lock.release();
  };
}
