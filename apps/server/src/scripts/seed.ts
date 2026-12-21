import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { pool } from '../infra/db/pool.js';
import { initialScoreState, applyBall } from '../domain/scoreboard.js';
import { bucketOf } from '../domain/predictions.js';

interface SeedBall {
  innings: number;
  overNo: number;
  ballInOver: number;
  isLegal: boolean;
  batter: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: 'wd' | 'nb' | 'b' | 'lb' | null;
  isWicket: boolean;
  dismissal: string | null;
  shotZone: string;
}

const SHOT_ZONES = [
  'cover',
  'extra-cover',
  'mid-off',
  'mid-on',
  'mid-wicket',
  'long-on',
  'long-off',
  'deep-square',
  'fine-leg',
  'third-man',
  'point',
];

function seededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * Generates realistic, duplicate-free match deliveries across `oversCount` overs
 * for a given lineup & format profile (no dismissed batter ever returns!).
 */
function buildRealisticBalls(opts: {
  seed: number;
  oversCount: number;
  batters: string[];
  bowlers: string[];
  keeper: string;
  format: 'T20' | 'ODI' | 'TEST';
}): SeedBall[] {
  const rng = seededRng(opts.seed);
  const out: SeedBall[] = [];
  const dismissed = new Set<string>();
  const dismissalKinds = [`c ${opts.keeper} b`, 'b', 'lbw b', 'c mid-off b', 'c deep square b'];

  const wicketProb = opts.format === 'TEST' ? 0.045 : opts.format === 'ODI' ? 0.055 : 0.065;
  const dotProb = opts.format === 'TEST' ? 0.56 : opts.format === 'ODI' ? 0.36 : 0.24;
  const sixProb = opts.format === 'TEST' ? 0.03 : opts.format === 'ODI' ? 0.08 : 0.14;
  const fourProb = opts.format === 'TEST' ? 0.14 : opts.format === 'ODI' ? 0.18 : 0.22;

  let strikeIdx = 0;
  for (let overNo = 1; overNo <= opts.oversCount; overNo += 1) {
    const bowler = opts.bowlers[(overNo - 1) % opts.bowlers.length];
    let legal = 0;

    while (legal < 6) {
      const alive = opts.batters.filter((b) => !dismissed.has(b));
      if (alive.length < 2) return out;
      const batter = alive[strikeIdx % 2];
      const r = rng();
      const zone = SHOT_ZONES[Math.floor(rng() * SHOT_ZONES.length)];

      // Occasional wide / no-ball
      if (r < 0.045) {
        out.push({
          innings: 1,
          overNo,
          ballInOver: legal + 1,
          isLegal: false,
          batter,
          bowler,
          runsBat: 0,
          extras: 1,
          extraType: 'wd',
          isWicket: false,
          dismissal: null,
          shotZone: 'wide',
        });
        continue;
      }

      legal += 1;
      if (r < 0.045 + wicketProb && alive.length > 2) {
        const d = `${dismissalKinds[Math.floor(rng() * dismissalKinds.length)]} ${bowler}`;
        dismissed.add(batter);
        out.push({
          innings: 1,
          overNo,
          ballInOver: legal,
          isLegal: true,
          batter,
          bowler,
          runsBat: 0,
          extras: 0,
          extraType: null,
          isWicket: true,
          dismissal: d,
          shotZone: 'keeper',
        });
        continue;
      }

      const roll2 = rng();
      let runsBat = 1;
      if (roll2 < dotProb) runsBat = 0;
      else if (roll2 < dotProb + sixProb) runsBat = 6;
      else if (roll2 < dotProb + sixProb + fourProb) runsBat = 4;
      else if (roll2 < 0.88) runsBat = 1;
      else runsBat = 2;

      out.push({
        innings: 1,
        overNo,
        ballInOver: legal,
        isLegal: true,
        batter,
        bowler,
        runsBat,
        extras: 0,
        extraType: null,
        isWicket: false,
        dismissal: null,
        shotZone: zone,
      });

      if (runsBat % 2 === 1) strikeIdx = 1 - strikeIdx;
    }
    strikeIdx = 1 - strikeIdx;
  }

  return out;
}

async function seedMatchData(opts: {
  matchId: string;
  balls: SeedBall[];
  openOverNo: number;
  resetIfFewerThan?: number;
  leaderboard: Array<{ userId: string; points: number }>;
  chatLines: Array<{ userId: string; text: string }>;
}): Promise<void> {
  const existing = await pool.query('SELECT count(*)::int AS cnt FROM balls WHERE match_id = $1', [
    opts.matchId,
  ]);
  const currentCnt = existing.rows[0]?.cnt ?? 0;

  if (opts.resetIfFewerThan && currentCnt > 0 && currentCnt < opts.resetIfFewerThan) {
    await pool.query('DELETE FROM balls WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM commentary WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM overs WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM over_results WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM chat_messages WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM leaderboard WHERE match_id = $1', [opts.matchId]);
  } else if (currentCnt > 0) {
    return;
  }

  let state = initialScoreState(1);
  let seq = 1;
  const overRuns = new Map<number, number>();
  const seenOvers = new Set<number>();

  for (const b of opts.balls) {
    state = applyBall(state, {
      innings: b.innings,
      runsBat: b.runsBat,
      extras: b.extras,
      isLegal: b.isLegal,
      isWicket: b.isWicket,
    });

    await pool.query(
      `INSERT INTO balls (match_id, seq, innings, over_no, ball_in_over, is_legal, batter, bowler, runs_bat, extras, extra_type, is_wicket, dismissal, shot_zone)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        opts.matchId,
        seq,
        b.innings,
        b.overNo,
        b.ballInOver,
        b.isLegal,
        b.batter,
        b.bowler,
        b.runsBat,
        b.extras,
        b.extraType,
        b.isWicket,
        b.dismissal,
        b.shotZone,
      ],
    );

    const line = b.isWicket
      ? `WICKET! ${b.batter} departs (${b.dismissal}) off ${b.bowler}.`
      : b.runsBat === 6
        ? `SIX! ${b.batter} launches ${b.bowler} deep over ${b.shotZone}.`
        : b.runsBat === 4
          ? `FOUR! ${b.batter} drives cleanly through ${b.shotZone}.`
          : b.extraType === 'wd'
            ? `Wide ball from ${b.bowler}, 1 extra added.`
            : b.runsBat === 0
              ? `Dot ball. Tight line from ${b.bowler} to ${b.batter}.`
              : `${b.runsBat} run${b.runsBat > 1 ? 's' : ''} worked toward ${b.shotZone} by ${b.batter}.`;

    await pool.query(
      `INSERT INTO commentary (match_id, seq, line, source)
       VALUES ($1,$2,$3,'template')
       ON CONFLICT DO NOTHING`,
      [opts.matchId, seq, line],
    );

    overRuns.set(b.overNo, (overRuns.get(b.overNo) ?? 0) + b.runsBat + b.extras);
    seenOvers.add(b.overNo);
    seq += 1;
  }

  for (const overNo of [...seenOvers].sort((a, b) => a - b)) {
    const runs = overRuns.get(overNo) ?? 0;
    await pool.query(
      `INSERT INTO overs (match_id, innings, over_no, status) VALUES ($1,1,$2,'completed')
       ON CONFLICT DO NOTHING`,
      [opts.matchId, overNo],
    );
    await pool.query(
      `INSERT INTO over_results (match_id, innings, over_no, runs, bucket) VALUES ($1,1,$2,$3,$4)
       ON CONFLICT DO NOTHING`,
      [opts.matchId, overNo, runs, bucketOf(runs)],
    );
  }

  await pool.query(
    `INSERT INTO overs (match_id, innings, over_no, status) VALUES ($1,1,$2,'open')
     ON CONFLICT DO NOTHING`,
    [opts.matchId, opts.openOverNo],
  );

  await pool.query(`UPDATE matches SET next_seq = $1, score_snapshot = $2 WHERE id = $3`, [
    seq,
    JSON.stringify(state),
    opts.matchId,
  ]);

  for (const entry of opts.leaderboard) {
    await pool.query(
      `INSERT INTO leaderboard (match_id, user_id, points) VALUES ($1, $2, $3)
       ON CONFLICT (match_id, user_id) DO NOTHING`,
      [opts.matchId, entry.userId, entry.points],
    );
  }

  for (const c of opts.chatLines) {
    await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, text, moderation) VALUES ($1, $2, $3, 'ok')`,
      [opts.matchId, c.userId, c.text],
    );
  }
}

async function seed(): Promise<void> {
  const adminHash = await bcrypt.hash(config.seedAdminPassword, 12);
  const fanHash = await bcrypt.hash(config.seedFanPassword, 12);

  await pool.query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, 'Match Admin', 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [config.seedAdminEmail, adminHash],
  );

  const fanEmail =
    config.seedFanEmail.toLowerCase() === config.seedAdminEmail.toLowerCase()
      ? 'fan@krikbuzz.dev'
      : config.seedFanEmail;

  const fanRes = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, 'Arjun Fan', 'fan')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [fanEmail, fanHash],
  );

  const upsertExtraFan = async (email: string, name: string) => {
    const r = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'fan')
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [email, fanHash, name],
    );
    return r.rows[0].id;
  };

  const fanId = fanRes.rows[0].id;
  const rheaId = await upsertExtraFan('rhea@krikbuzz.dev', 'Rhea Patel');
  const kabirId = await upsertExtraFan('kabir@krikbuzz.dev', 'Kabir Verma');
  const meeraId = await upsertExtraFan('meera@krikbuzz.dev', 'Meera Nair');
  const vikramId = await upsertExtraFan('vikram@krikbuzz.dev', 'Vikram Singh');
  const ananyaId = await upsertExtraFan('ananya@krikbuzz.dev', 'Ananya Rao');

  // 7 ongoing matches: 2 T20, 2 TEST (1 in Tea Break), 3 ODI
  const matches = [
    {
      id: config.demoMatchId,
      team_a: 'India',
      team_b: 'Australia',
      team_a_short: 'IND',
      team_b_short: 'AUS',
      format: 'T20',
      series: 'Super Series T20 - 3rd Match',
      venue: 'Wankhede Stadium, Mumbai',
      total_overs: 20,
      status: 'live',
      session_note: null,
    },
    {
      id: 'wi-sl-t20',
      team_a: 'West Indies',
      team_b: 'Sri Lanka',
      team_a_short: 'WI',
      team_b_short: 'SL',
      format: 'T20',
      series: 'Island Challenge - 2nd T20I',
      venue: 'Kensington Oval, Bridgetown',
      total_overs: 20,
      status: 'live',
      session_note: null,
    },
    {
      id: 'nz-pak-test',
      team_a: 'New Zealand',
      team_b: 'Pakistan',
      team_a_short: 'NZ',
      team_b_short: 'PAK',
      format: 'TEST',
      series: 'Basin Reserve Test - Day 3',
      venue: 'Basin Reserve, Wellington',
      total_overs: 90,
      status: 'live',
      session_note: null,
    },
    {
      id: 'ind-eng-test',
      team_a: 'India',
      team_b: 'England',
      team_a_short: 'IND',
      team_b_short: 'ENG',
      format: 'TEST',
      series: 'Heritage Trophy Test - Day 2',
      venue: 'Edgbaston, Birmingham',
      total_overs: 90,
      status: 'live',
      session_note: 'TEA BREAK',
    },
    {
      id: 'eng-sa-odi',
      team_a: 'England',
      team_b: 'South Africa',
      team_a_short: 'ENG',
      team_b_short: 'SA',
      format: 'ODI',
      series: 'Crown Trophy - 2nd ODI',
      venue: "Lord's Cricket Ground, London",
      total_overs: 50,
      status: 'live',
      session_note: null,
    },
    {
      id: 'aus-ban-odi',
      team_a: 'Australia',
      team_b: 'Bangladesh',
      team_a_short: 'AUS',
      team_b_short: 'BAN',
      format: 'ODI',
      series: 'Southern Cross Series - 1st ODI',
      venue: 'Adelaide Oval, Adelaide',
      total_overs: 50,
      status: 'live',
      session_note: null,
    },
    {
      id: 'pak-afg-odi',
      team_a: 'Pakistan',
      team_b: 'Afghanistan',
      team_a_short: 'PAK',
      team_b_short: 'AFG',
      format: 'ODI',
      series: 'Crescent Cup - 3rd ODI',
      venue: 'Gaddafi Stadium, Lahore',
      total_overs: 50,
      status: 'live',
      session_note: null,
    },
  ];

  for (const m of matches) {
    await pool.query(
      `INSERT INTO matches (id, team_a, team_b, team_a_short, team_b_short, format, series, venue, total_overs, status, session_note, next_seq, score_snapshot)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1,$12)
       ON CONFLICT (id) DO UPDATE
         SET status = EXCLUDED.status,
             session_note = EXCLUDED.session_note,
             series = EXCLUDED.series`,
      [
        m.id,
        m.team_a,
        m.team_b,
        m.team_a_short,
        m.team_b_short,
        m.format,
        m.series,
        m.venue,
        m.total_overs,
        m.status,
        m.session_note,
        JSON.stringify(initialScoreState(1)),
      ],
    );
  }

  // Keep demo match data untouched if already populated with live balls; seed if empty
  await seedMatchData({
    matchId: config.demoMatchId,
    balls: buildRealisticBalls({
      seed: 101,
      oversCount: 7,
      batters: ['R. Sharma', 'S. Gill', 'V. Kohli', 'S. Yadav', 'H. Pandya', 'R. Jadeja', 'K.L. Rahul'],
      bowlers: ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'G. Maxwell'],
      keeper: 'Inglis',
      format: 'T20',
    }),
    openOverNo: 8,
    leaderboard: [
      { userId: rheaId, points: 36 },
      { userId: meeraId, points: 29 },
      { userId: fanId, points: 23 },
      { userId: vikramId, points: 19 },
      { userId: kabirId, points: 16 },
      { userId: ananyaId, points: 10 },
    ],
    chatLines: [
      { userId: rheaId, text: 'Blistering powerplay at Wankhede tonight!' },
      { userId: vikramId, text: 'Calling 11+ runs in the next over.' },
      { userId: meeraId, text: 'Aussie pacers need a breakthrough fast.' },
      { userId: kabirId, text: 'Rohit timing those cover drives effortlessly.' },
    ],
  });

  // 2nd T20: West Indies vs Sri Lanka (live!)
  await seedMatchData({
    matchId: 'wi-sl-t20',
    balls: buildRealisticBalls({
      seed: 202,
      oversCount: 8,
      batters: ['B. King', 'N. Pooran', 'S. Hope', 'R. Powell', 'S. Hetmyer', 'A. Russell', 'R. Chase'],
      bowlers: ['W. Hasaranga', 'M. Pathirana', 'M. Theekshana', 'D. Chameera', 'D. Shanaka'],
      keeper: 'Mendis',
      format: 'T20',
    }),
    openOverNo: 9,
    resetIfFewerThan: 30,
    leaderboard: [
      { userId: vikramId, points: 33 },
      { userId: rheaId, points: 26 },
      { userId: fanId, points: 20 },
      { userId: ananyaId, points: 16 },
      { userId: kabirId, points: 13 },
    ],
    chatLines: [
      { userId: vikramId, text: 'Pooran clearing the Bridgetown ropes with ease!' },
      { userId: ananyaId, text: 'Hasaranga googly is turning sharp under the breeze.' },
      { userId: kabirId, text: 'Easy 200+ total coming if West Indies keep this tempo.' },
    ],
  });

  // 1st Test: New Zealand vs Pakistan (Day 3 active)
  await seedMatchData({
    matchId: 'nz-pak-test',
    balls: buildRealisticBalls({
      seed: 303,
      oversCount: 12,
      batters: ['T. Latham', 'D. Conway', 'K. Williamson', 'R. Ravindra', 'D. Mitchell', 'T. Blundell', 'G. Phillips'],
      bowlers: ['S. Afridi', 'N. Shah', 'A. Ali', 'N. Ali', 'S. Sajid'],
      keeper: 'Rizwan',
      format: 'TEST',
    }),
    openOverNo: 13,
    resetIfFewerThan: 30,
    leaderboard: [
      { userId: meeraId, points: 30 },
      { userId: rheaId, points: 23 },
      { userId: fanId, points: 19 },
      { userId: kabirId, points: 13 },
      { userId: vikramId, points: 10 },
    ],
    chatLines: [
      { userId: meeraId, text: 'Proper Test cricket at Basin Reserve this morning.' },
      { userId: rheaId, text: 'Williamson leaving everything outside off stump with discipline.' },
      { userId: ananyaId, text: 'Naseem Shah hitting a relentless seam length!' },
    ],
  });

  // 2nd Test: India vs England (Day 2 - TEA BREAK!)
  await seedMatchData({
    matchId: 'ind-eng-test',
    balls: buildRealisticBalls({
      seed: 404,
      oversCount: 14,
      batters: ['Y. Jaiswal', 'R. Sharma', 'S. Gill', 'V. Kohli', 'R. Pant', 'K.L. Rahul', 'R. Jadeja'],
      bowlers: ['M. Wood', 'C. Woakes', 'G. Atkinson', 'S. Bashir', 'B. Stokes'],
      keeper: 'Smith',
      format: 'TEST',
    }),
    openOverNo: 15,
    resetIfFewerThan: 30,
    leaderboard: [
      { userId: ananyaId, points: 42 },
      { userId: meeraId, points: 32 },
      { userId: rheaId, points: 26 },
      { userId: fanId, points: 20 },
      { userId: vikramId, points: 13 },
    ],
    chatLines: [
      { userId: ananyaId, text: 'Players walking off for Tea Break at Edgbaston.' },
      { userId: meeraId, text: 'Great second session — India stayed ahead on the scoring rate.' },
      { userId: vikramId, text: 'Expect Mark Wood to steam in right after tea!' },
    ],
  });

  // 1st ODI: England vs South Africa
  await seedMatchData({
    matchId: 'eng-sa-odi',
    balls: buildRealisticBalls({
      seed: 505,
      oversCount: 9,
      batters: ['P. Salt', 'B. Duckett', 'J. Root', 'H. Brook', 'J. Buttler', 'L. Livingstone', 'W. Jacks'],
      bowlers: ['K. Rabada', 'M. Jansen', 'A. Nortje', 'K. Maharaj', 'L. Ngidi'],
      keeper: 'Klaasen',
      format: 'ODI',
    }),
    openOverNo: 10,
    resetIfFewerThan: 30,
    leaderboard: [
      { userId: rheaId, points: 39 },
      { userId: kabirId, points: 29 },
      { userId: fanId, points: 23 },
      { userId: meeraId, points: 19 },
      { userId: ananyaId, points: 13 },
    ],
    chatLines: [
      { userId: rheaId, text: "Root and Salt look effortless under the sun at Lord's." },
      { userId: kabirId, text: 'Rabada extracting lovely bounce off the slope!' },
      { userId: vikramId, text: 'Predicting 6-10 runs in the final powerplay over.' },
    ],
  });

  // 2nd ODI: Australia vs Bangladesh
  await seedMatchData({
    matchId: 'aus-ban-odi',
    balls: buildRealisticBalls({
      seed: 606,
      oversCount: 9,
      batters: ['T. Head', 'M. Marsh', 'S. Smith', 'M. Labuschagne', 'J. Inglis', 'G. Maxwell', 'M. Stoinis'],
      bowlers: ['T. Ahmed', 'M. Rahman', 'M. Miraz', 'S. Islam', 'T. Sakib'],
      keeper: 'Litton',
      format: 'ODI',
    }),
    openOverNo: 10,
    resetIfFewerThan: 30,
    leaderboard: [
      { userId: kabirId, points: 35 },
      { userId: vikramId, points: 26 },
      { userId: fanId, points: 22 },
      { userId: rheaId, points: 16 },
    ],
    chatLines: [
      { userId: kabirId, text: 'Travis Head playing his natural game at Adelaide Oval.' },
      { userId: meeraId, text: 'Mustafizur cutters could slow things down in the middle overs.' },
    ],
  });

  // 3rd ODI: Pakistan vs Afghanistan
  await seedMatchData({
    matchId: 'pak-afg-odi',
    balls: buildRealisticBalls({
      seed: 707,
      oversCount: 9,
      batters: ['S. Ayub', 'F. Zaman', 'B. Azam', 'M. Rizwan', 'S. Shakeel', 'A. Salman', 'S. Afridi'],
      bowlers: ['F. Farooqi', 'R. Khan', 'M. Nabi', 'N. Ahmad', 'A. Omarzai'],
      keeper: 'Gurbaz',
      format: 'ODI',
    }),
    openOverNo: 10,
    resetIfFewerThan: 30,
    leaderboard: [
      { userId: meeraId, points: 38 },
      { userId: ananyaId, points: 29 },
      { userId: fanId, points: 23 },
      { userId: kabirId, points: 16 },
      { userId: vikramId, points: 13 },
    ],
    chatLines: [
      { userId: meeraId, text: 'Packed house in Lahore — electric atmosphere!' },
      { userId: ananyaId, text: 'Rashid Khan vs Babar Azam is always must-watch cricket.' },
      { userId: rheaId, text: 'Hard to pick a winner from this pitch.' },
    ],
  });

  console.log('[seed] complete (7 live matches: 2 T20, 2 TEST [1 TEA BREAK], 3 ODI)');
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
