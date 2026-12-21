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

const DEMO_SEED_BALLS: SeedBall[] = [
  // Over 1 (8 runs, bucket 6-10)
  { innings: 1, overNo: 1, ballInOver: 1, isLegal: true, batter: 'R. Sharma', bowler: 'M. Starc', runsBat: 4, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'cover' },
  { innings: 1, overNo: 1, ballInOver: 2, isLegal: true, batter: 'R. Sharma', bowler: 'M. Starc', runsBat: 0, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'mid-off' },
  { innings: 1, overNo: 1, ballInOver: 3, isLegal: true, batter: 'R. Sharma', bowler: 'M. Starc', runsBat: 1, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'mid-wicket' },
  { innings: 1, overNo: 1, ballInOver: 4, isLegal: true, batter: 'S. Gill', bowler: 'M. Starc', runsBat: 0, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'point' },
  { innings: 1, overNo: 1, ballInOver: 5, isLegal: true, batter: 'S. Gill', bowler: 'M. Starc', runsBat: 2, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'deep-square' },
  { innings: 1, overNo: 1, ballInOver: 6, isLegal: true, batter: 'S. Gill', bowler: 'M. Starc', runsBat: 1, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'long-on' },
  // Over 2 (13 runs, bucket 11+)
  { innings: 1, overNo: 2, ballInOver: 1, isLegal: true, batter: 'S. Gill', bowler: 'P. Cummins', runsBat: 4, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'extra-cover' },
  { innings: 1, overNo: 2, ballInOver: 2, isLegal: true, batter: 'S. Gill', bowler: 'P. Cummins', runsBat: 6, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'long-on' },
  { innings: 1, overNo: 2, ballInOver: 3, isLegal: false, batter: 'S. Gill', bowler: 'P. Cummins', runsBat: 0, extras: 1, extraType: 'wd', isWicket: false, dismissal: null, shotZone: 'wide' },
  { innings: 1, overNo: 2, ballInOver: 3, isLegal: true, batter: 'S. Gill', bowler: 'P. Cummins', runsBat: 0, extras: 0, extraType: null, isWicket: true, dismissal: 'c Inglis b Cummins', shotZone: 'keeper' },
  { innings: 1, overNo: 2, ballInOver: 4, isLegal: true, batter: 'V. Kohli', bowler: 'P. Cummins', runsBat: 1, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'third-man' },
  { innings: 1, overNo: 2, ballInOver: 5, isLegal: true, batter: 'R. Sharma', bowler: 'P. Cummins', runsBat: 1, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'mid-on' },
  { innings: 1, overNo: 2, ballInOver: 6, isLegal: true, batter: 'V. Kohli', bowler: 'P. Cummins', runsBat: 0, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'cover' },
  // Over 3 (5 runs, bucket 0-5)
  { innings: 1, overNo: 3, ballInOver: 1, isLegal: true, batter: 'R. Sharma', bowler: 'J. Hazlewood', runsBat: 0, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'mid-off' },
  { innings: 1, overNo: 3, ballInOver: 2, isLegal: true, batter: 'R. Sharma', bowler: 'J. Hazlewood', runsBat: 4, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'fine-leg' },
  { innings: 1, overNo: 3, ballInOver: 3, isLegal: true, batter: 'R. Sharma', bowler: 'J. Hazlewood', runsBat: 1, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'mid-wicket' },
  { innings: 1, overNo: 3, ballInOver: 4, isLegal: true, batter: 'V. Kohli', bowler: 'J. Hazlewood', runsBat: 0, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'point' },
  { innings: 1, overNo: 3, ballInOver: 5, isLegal: true, batter: 'V. Kohli', bowler: 'J. Hazlewood', runsBat: 0, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'cover' },
  { innings: 1, overNo: 3, ballInOver: 6, isLegal: true, batter: 'V. Kohli', bowler: 'J. Hazlewood', runsBat: 0, extras: 0, extraType: null, isWicket: false, dismissal: null, shotZone: 'mid-off' },
];

async function seed(): Promise<void> {
  const adminHash = await bcrypt.hash(config.seedAdminPassword, 12);
  const fanHash = await bcrypt.hash(config.seedFanPassword, 12);

  await pool.query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, 'Match Admin', 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [config.seedAdminEmail, adminHash],
  );

  const fanRes = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, 'Arjun Fan', 'fan')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [config.seedFanEmail, fanHash],
  );

  const rheaRes = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ('rhea@krikbuzz.dev', $1, 'Rhea Patel', 'fan')
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [fanHash],
  );

  const kabirRes = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ('kabir@krikbuzz.dev', $1, 'Kabir Verma', 'fan')
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [fanHash],
  );

  // Seed matches across formats for rich ticker & format filters
  const matches = [
    {
      id: config.demoMatchId,
      team_a: 'India',
      team_b: 'Australia',
      team_a_short: 'IND',
      team_b_short: 'AUS',
      format: 'T20',
      series: 'Super Series T20 · 3rd Match',
      venue: 'Wankhede Stadium, Mumbai',
      total_overs: 20,
      status: 'live',
      score_snapshot: { innings: 1, runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0 },
    },
    {
      id: 'eng-sa-odi',
      team_a: 'England',
      team_b: 'South Africa',
      team_a_short: 'ENG',
      team_b_short: 'SA',
      format: 'ODI',
      series: 'Crown Trophy · 2nd ODI',
      venue: "Lord's Cricket Ground, London",
      total_overs: 50,
      status: 'live',
      score_snapshot: { innings: 1, runs: 248, wickets: 4, legalBalls: 252, overs: '42.0', runRate: 5.9 },
    },
    {
      id: 'nz-pak-test',
      team_a: 'New Zealand',
      team_b: 'Pakistan',
      team_a_short: 'NZ',
      team_b_short: 'PAK',
      format: 'TEST',
      series: 'Basin Reserve Test · Day 3',
      venue: 'Basin Reserve, Wellington',
      total_overs: 90,
      status: 'live',
      score_snapshot: { innings: 1, runs: 312, wickets: 6, legalBalls: 504, overs: '84.0', runRate: 3.71 },
    },
    {
      id: 'wi-sl-t20',
      team_a: 'West Indies',
      team_b: 'Sri Lanka',
      team_a_short: 'WI',
      team_b_short: 'SL',
      format: 'T20',
      series: 'Island Challenge · Final',
      venue: 'Kensington Oval, Bridgetown',
      total_overs: 20,
      status: 'scheduled',
      score_snapshot: { innings: 1, runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0 },
    },
  ];

  for (const m of matches) {
    await pool.query(
      `INSERT INTO matches (id, team_a, team_b, team_a_short, team_b_short, format, series, venue, total_overs, status, next_seq, score_snapshot)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11)
       ON CONFLICT (id) DO NOTHING`,
      [m.id, m.team_a, m.team_b, m.team_a_short, m.team_b_short, m.format, m.series, m.venue, m.total_overs, m.status, JSON.stringify(m.score_snapshot)],
    );
  }

  // Seed initial balls for demo match if empty
  const existingBalls = await pool.query('SELECT count(*)::int AS cnt FROM balls WHERE match_id = $1', [config.demoMatchId]);
  if ((existingBalls.rows[0]?.cnt ?? 0) === 0) {
    let state = initialScoreState();
    let seq = 1;
    const overRuns = new Map<number, number>();

    for (const b of DEMO_SEED_BALLS) {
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
        [config.demoMatchId, seq, b.innings, b.overNo, b.ballInOver, b.isLegal, b.batter, b.bowler, b.runsBat, b.extras, b.extraType, b.isWicket, b.dismissal, b.shotZone],
      );

      const line = b.isWicket
        ? `WICKET! ${b.batter} departs (${b.dismissal}) off ${b.bowler}.`
        : b.runsBat === 6
          ? `SIX! ${b.batter} launches ${b.bowler} deep into the stands over ${b.shotZone}!`
          : b.runsBat === 4
            ? `FOUR! ${b.batter} threads the ball cleanly through ${b.shotZone}.`
            : b.extraType === 'wd'
              ? `Wide ball from ${b.bowler}, 1 extra added.`
              : b.runsBat === 0
                ? `Dot ball. ${b.bowler} keeps it tight to ${b.batter}.`
                : `${b.runsBat} run${b.runsBat > 1 ? 's' : ''} worked toward ${b.shotZone} by ${b.batter}.`;

      await pool.query(
        `INSERT INTO commentary (match_id, seq, line, source)
         VALUES ($1,$2,$3,'template')
         ON CONFLICT DO NOTHING`,
        [config.demoMatchId, seq, line],
      );

      overRuns.set(b.overNo, (overRuns.get(b.overNo) ?? 0) + b.runsBat + b.extras);
      seq += 1;
    }

    for (const overNo of [1, 2, 3]) {
      const runs = overRuns.get(overNo) ?? 0;
      await pool.query(
        `INSERT INTO overs (match_id, innings, over_no, status) VALUES ($1,1,$2,'completed')
         ON CONFLICT DO NOTHING`,
        [config.demoMatchId, overNo],
      );
      await pool.query(
        `INSERT INTO over_results (match_id, innings, over_no, runs, bucket) VALUES ($1,1,$2,$3,$4)
         ON CONFLICT DO NOTHING`,
        [config.demoMatchId, overNo, runs, bucketOf(runs)],
      );
    }

    // Over 4 starts open for predictions!
    await pool.query(
      `INSERT INTO overs (match_id, innings, over_no, status) VALUES ($1,1,4,'open')
       ON CONFLICT DO NOTHING`,
      [config.demoMatchId],
    );

    await pool.query(
      `UPDATE matches SET next_seq = $1, score_snapshot = $2 WHERE id = $3`,
      [seq, JSON.stringify(state), config.demoMatchId],
    );

    // Seed leaderboard entries
    const fanId = fanRes.rows[0].id;
    const rheaId = rheaRes.rows[0].id;
    const kabirId = kabirRes.rows[0].id;

    await pool.query(
      `INSERT INTO leaderboard (match_id, user_id, points) VALUES
       ($1, $2, 23), ($1, $3, 16), ($1, $4, 13)
       ON CONFLICT (match_id, user_id) DO NOTHING`,
      [config.demoMatchId, rheaId, fanId, kabirId],
    );

    await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, text, moderation) VALUES
       ($1, $2, 'What a blistering start by Sharma and Kohli at Wankhede!', 'ok'),
       ($1, $3, 'Calling 11+ runs in the 4th over!', 'ok')`,
      [config.demoMatchId, rheaId, kabirId],
    );
  }

  console.log('[seed] complete');
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
