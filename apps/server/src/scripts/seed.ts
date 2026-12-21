import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { pool } from '../infra/db/pool.js';
import { initialScoreState, applyBall } from '../domain/scoreboard.js';
import { bucketOf } from '../domain/predictions.js';
import { getLineupsForMatch } from '../workers/simulator.js';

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

const FORCE_RESET = process.argv.includes('--force-reset') || process.env.FORCE_RESET === 'true';

const LEGACY_MATCH_IDS = [
  'ind-eng-test',
  'eng-sa-odi',
  'aus-ban-odi',
  'pak-afg-odi',
  'wi-sl-t20',
  'nz-pak-test',
  'sco-ned-odi',
];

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
 * Generates realistic, duplicate-free match deliveries for a single innings
 * using strictly the given nation's batters and the opposing nation's bowlers.
 */
function buildRealisticBalls(opts: {
  seed: number;
  innings: 1 | 2;
  oversCount: number;
  batters: string[];
  bowlers: string[];
  keeper: string;
  format: 'T20' | 'ODI' | 'TEST';
  maxTargetRuns?: number;
  forceAllOut?: boolean;
}): SeedBall[] {
  const rng = seededRng(opts.seed);
  const out: SeedBall[] = [];
  const dismissed = new Set<string>();
  const dismissalKinds = [`c ${opts.keeper} b`, 'b', 'lbw b', 'c mid-off b', 'c deep square b'];

  // Authentic international cricket scoring & wicket rates per format:
  // T20 ~8.0-9.2 RR (160-185 in 20 ov) | ODI ~5.4-6.2 RR (270-310 in 50 ov) | TEST ~3.0-3.8 RR
  const wicketProb = opts.format === 'TEST' ? 0.032 : opts.format === 'ODI' ? 0.025 : 0.042;
  const dotProb = opts.format === 'TEST' ? 0.62 : opts.format === 'ODI' ? 0.44 : 0.30;
  const sixProb = opts.format === 'TEST' ? 0.008 : opts.format === 'ODI' ? 0.028 : 0.06;
  const fourProb = opts.format === 'TEST' ? 0.062 : opts.format === 'ODI' ? 0.095 : 0.13;
  let totalRuns = 0;

  let strikeIdx = 0;
  for (let overNo = 1; overNo <= opts.oversCount; overNo += 1) {
    const bowler = opts.bowlers[(overNo - 1) % opts.bowlers.length];
    let legal = 0;

    while (legal < 6) {
      if (opts.maxTargetRuns !== undefined && totalRuns >= opts.maxTargetRuns) {
        return out;
      }
      const alive = opts.batters.filter((b) => !dismissed.has(b));
      if (alive.length < 2) return out;
      const batter = alive[strikeIdx % 2];
      const r = rng();
      const zone = SHOT_ZONES[Math.floor(rng() * SHOT_ZONES.length)];

      if (r < 0.03) {
        out.push({
          innings: opts.innings,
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
        totalRuns += 1;
        continue;
      }

      legal += 1;
      const ballsLeftInInnings = (opts.oversCount - overNo) * 6 + (6 - legal);
      const remainingWicketsNeeded = alive.length - 1;
      const mustTakeWicket = Boolean(opts.forceAllOut && ballsLeftInInnings < remainingWicketsNeeded);

      if (mustTakeWicket || (r < 0.03 + wicketProb && alive.length > 2)) {
        const d = `${dismissalKinds[Math.floor(rng() * dismissalKinds.length)]} ${bowler}`;
        dismissed.add(batter);
        out.push({
          innings: opts.innings,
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
      else if (roll2 < 0.90) runsBat = 1;
      else runsBat = 2;

      totalRuns += runsBat;
      out.push({
        innings: opts.innings,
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
  openInnings: 1 | 2;
  openOverNo: number;
  forceReset?: boolean;
  leaderboard: Array<{ userId: string; points: number }>;
  chatLines: Array<{ userId: string; text: string }>;
}): Promise<void> {
  const existing = await pool.query('SELECT count(*)::int AS cnt FROM balls WHERE match_id = $1', [
    opts.matchId,
  ]);
  const currentCnt = existing.rows[0]?.cnt ?? 0;

  if (opts.forceReset || FORCE_RESET) {
    await pool.query('DELETE FROM balls WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM commentary WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM overs WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM over_results WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM innings_summaries WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM chat_messages WHERE match_id = $1', [opts.matchId]);
    await pool.query('DELETE FROM leaderboard WHERE match_id = $1', [opts.matchId]);
  } else if (currentCnt > 0) {
    return;
  }

  let currentInnings = 1;
  let state = initialScoreState(1);
  let seq = 1;
  const overRuns = new Map<string, { innings: number; overNo: number; runs: number }>();

  for (const b of opts.balls) {
    if (b.innings !== currentInnings) {
      currentInnings = b.innings;
      state = initialScoreState(b.innings);
    }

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

    const key = `${b.innings}:${b.overNo}`;
    const prev = overRuns.get(key) ?? { innings: b.innings, overNo: b.overNo, runs: 0 };
    prev.runs += b.runsBat + b.extras;
    overRuns.set(key, prev);
    seq += 1;
  }

  for (const ov of [...overRuns.values()].sort((a, b) => a.innings - b.innings || a.overNo - b.overNo)) {
    await pool.query(
      `INSERT INTO overs (match_id, innings, over_no, status) VALUES ($1,$2,$3,'completed')
       ON CONFLICT DO NOTHING`,
      [opts.matchId, ov.innings, ov.overNo],
    );
    await pool.query(
      `INSERT INTO over_results (match_id, innings, over_no, runs, bucket) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT DO NOTHING`,
      [opts.matchId, ov.innings, ov.overNo, ov.runs, bucketOf(ov.runs)],
    );
  }

  await pool.query(
    `INSERT INTO overs (match_id, innings, over_no, status) VALUES ($1,$2,$3,'open')
     ON CONFLICT DO NOTHING`,
    [opts.matchId, opts.openInnings, opts.openOverNo],
  );

  // Ensure seeded match stays strictly 'live' with its freshly computed score snapshot
  await pool.query(
    `UPDATE matches SET next_seq = $1, score_snapshot = $2, status = 'live' WHERE id = $3`,
    [seq, JSON.stringify(state), opts.matchId],
  );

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

  // Remove legacy match IDs that previously overlapped teams
  for (const oldId of LEGACY_MATCH_IDS) {
    await pool.query(`DELETE FROM matches WHERE id = $1`, [oldId]);
  }

  // 7 ongoing matches (2 T20, 2 TEST w/ 1 TEA BREAK, 3 ODI) featuring Dec 22 - Jan 21 international tours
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
      id: 'ind-sa-t20',
      team_a: 'India W',
      team_b: 'South Africa W',
      team_a_short: 'IND',
      team_b_short: 'SA',
      format: 'T20',
      series: 'India W in SA · 1st T20I (Dec 22, 5:30 PM IST)',
      venue: 'Kingsmead, Durban',
      total_overs: 20,
      status: 'live',
      session_note: null,
    },
    {
      id: 'nz-aus-test',
      team_a: 'New Zealand',
      team_b: 'Australia',
      team_a_short: 'NZ',
      team_b_short: 'AUS',
      format: 'TEST',
      series: 'NZ in Australia · 3rd Test (Dec 26, 5:00 AM IST)',
      venue: 'Melbourne Cricket Ground (MCG)',
      total_overs: 90,
      status: 'live',
      session_note: null,
    },
    {
      id: 'eng-sa-test',
      team_a: 'England',
      team_b: 'South Africa',
      team_a_short: 'ENG',
      team_b_short: 'SA',
      format: 'TEST',
      series: 'ENG in SA · 2nd Test Boxing Day (Dec 26, 1:30 PM IST)',
      venue: 'SuperSport Park, Centurion',
      total_overs: 90,
      status: 'live',
      session_note: 'TEA BREAK',
    },
    {
      id: 'sl-nz-odi',
      team_a: 'Sri Lanka',
      team_b: 'New Zealand',
      team_a_short: 'SL',
      team_b_short: 'NZ',
      format: 'ODI',
      series: 'Sri Lanka in New Zealand · 1st ODI (Jan 16)',
      venue: 'Eden Park, Auckland',
      total_overs: 50,
      status: 'live',
      session_note: null,
    },
    {
      id: 'ban-afg-odi',
      team_a: 'Bangladesh',
      team_b: 'Afghanistan',
      team_a_short: 'BAN',
      team_b_short: 'AFG',
      format: 'ODI',
      series: 'Crescent Trophy - 2nd ODI',
      venue: 'ZACS, Chattogram',
      total_overs: 50,
      status: 'live',
      session_note: null,
    },
    {
      id: 'ire-zim-odi',
      team_a: 'Ireland',
      team_b: 'Zimbabwe',
      team_a_short: 'IRE',
      team_b_short: 'ZIM',
      format: 'ODI',
      series: 'Emerald Cup - 1st ODI',
      venue: 'Malahide Cricket Club, Dublin',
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
         SET team_a = EXCLUDED.team_a,
             team_b = EXCLUDED.team_b,
             team_a_short = EXCLUDED.team_a_short,
             team_b_short = EXCLUDED.team_b_short,
             status = EXCLUDED.status,
             session_note = EXCLUDED.session_note,
             series = EXCLUDED.series,
             venue = EXCLUDED.venue`,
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

  // 1) T20 demo: India vs Australia (active live match!)
  const demoLineup = getLineupsForMatch(config.demoMatchId);
  await seedMatchData({
    matchId: config.demoMatchId,
    balls: buildRealisticBalls({
      seed: 101,
      innings: 1,
      oversCount: 7,
      batters: demoLineup.teamA,
      bowlers: demoLineup.teamBBowlers,
      keeper: demoLineup.keeperB,
      format: 'T20',
    }),
    openInnings: 1,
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

  // 2) T20: India W in South Africa - 1st T20I (Dec 22, 5:30 PM IST)
  const indSa = getLineupsForMatch('ind-sa-t20');
  const indSaInn1 = buildRealisticBalls({
    seed: 202,
    innings: 1,
    oversCount: 20,
    batters: indSa.teamA,
    bowlers: indSa.teamBBowlers,
    keeper: indSa.keeperB,
    format: 'T20',
  });
  const indSaInn1Runs = indSaInn1.reduce((acc, b) => acc + b.runsBat + b.extras, 0);
  await seedMatchData({
    matchId: 'ind-sa-t20',
    balls: [
      ...indSaInn1,
      ...buildRealisticBalls({
        seed: 203,
        innings: 2,
        oversCount: 11,
        batters: indSa.teamB,
        bowlers: indSa.teamABowlers,
        keeper: indSa.keeperA,
        format: 'T20',
        maxTargetRuns: indSaInn1Runs + 1,
      }),
    ],
    openInnings: 2,
    openOverNo: 12,
    leaderboard: [
      { userId: vikramId, points: 33 },
      { userId: rheaId, points: 26 },
      { userId: fanId, points: 20 },
      { userId: ananyaId, points: 16 },
      { userId: kabirId, points: 13 },
    ],
    chatLines: [
      { userId: vikramId, text: 'Mandhana and Harmanpreet set a classy total at Kingsmead!' },
      { userId: ananyaId, text: 'Next T20Is on Dec 26, Dec 29, and Dec 30 (9:30 PM IST).' },
      { userId: kabirId, text: 'Laura Wolvaardt pacing the South Africa W chase smoothly.' },
    ],
  });

  // 3) TEST: New Zealand in Australia - 3rd Test at MCG (Dec 26, 5:00 AM IST)
  const nzAus = getLineupsForMatch('nz-aus-test');
  await seedMatchData({
    matchId: 'nz-aus-test',
    balls: [
      ...buildRealisticBalls({
        seed: 303,
        innings: 1,
        oversCount: 42,
        batters: nzAus.teamA,
        bowlers: nzAus.teamBBowlers,
        keeper: nzAus.keeperB,
        format: 'TEST',
        forceAllOut: true,
      }),
      ...buildRealisticBalls({
        seed: 304,
        innings: 2,
        oversCount: 14,
        batters: nzAus.teamB,
        bowlers: nzAus.teamABowlers,
        keeper: nzAus.keeperA,
        format: 'TEST',
      }),
    ],
    openInnings: 2,
    openOverNo: 15,
    leaderboard: [
      { userId: meeraId, points: 30 },
      { userId: rheaId, points: 23 },
      { userId: fanId, points: 19 },
      { userId: kabirId, points: 13 },
      { userId: vikramId, points: 10 },
    ],
    chatLines: [
      { userId: meeraId, text: 'Classic Boxing Day Test atmosphere at the MCG!' },
      { userId: rheaId, text: '4th Test follows Jan 3 in Sydney (5:00 AM IST).' },
      { userId: ananyaId, text: 'Steve Smith and Labuschagne digging in against Southee and Henry.' },
    ],
  });

  // 4) TEST: England in South Africa - Boxing Day 2nd Test at Centurion (TEA BREAK)
  const engSa = getLineupsForMatch('eng-sa-test');
  await seedMatchData({
    matchId: 'eng-sa-test',
    balls: buildRealisticBalls({
      seed: 404,
      innings: 1,
      oversCount: 36,
      batters: engSa.teamA,
      bowlers: engSa.teamBBowlers,
      keeper: engSa.keeperB,
      format: 'TEST',
    }),
    openInnings: 1,
    openOverNo: 37,
    leaderboard: [
      { userId: ananyaId, points: 42 },
      { userId: meeraId, points: 32 },
      { userId: rheaId, points: 26 },
      { userId: fanId, points: 20 },
      { userId: vikramId, points: 13 },
    ],
    chatLines: [
      { userId: ananyaId, text: 'Players walking off for Tea Break at SuperSport Park, Centurion.' },
      { userId: meeraId, text: '3rd Test follows Jan 3, then ODIs on Jan 10, 13, and 15.' },
      { userId: vikramId, text: 'Expect Rabada to come steaming in right after tea!' },
    ],
  });

  // 5) ODI: Bangladesh vs Afghanistan (full 50.0 ov Innings 1 + live chase strictly below target!)
  const banAfg = getLineupsForMatch('ban-afg-odi');
  const banAfgInn1 = buildRealisticBalls({
    seed: 505,
    innings: 1,
    oversCount: 50,
    batters: banAfg.teamA,
    bowlers: banAfg.teamBBowlers,
    keeper: banAfg.keeperB,
    format: 'ODI',
  });
  const banAfgInn1Runs = banAfgInn1.reduce((acc, b) => acc + b.runsBat + b.extras, 0);
  await seedMatchData({
    matchId: 'ban-afg-odi',
    balls: [
      ...banAfgInn1,
      ...buildRealisticBalls({
        seed: 506,
        innings: 2,
        oversCount: 14,
        batters: banAfg.teamB,
        bowlers: banAfg.teamABowlers,
        keeper: banAfg.keeperA,
        format: 'ODI',
        maxTargetRuns: banAfgInn1Runs + 1,
      }),
    ],
    openInnings: 2,
    openOverNo: 15,
    leaderboard: [
      { userId: rheaId, points: 39 },
      { userId: kabirId, points: 29 },
      { userId: fanId, points: 23 },
      { userId: meeraId, points: 19 },
      { userId: ananyaId, points: 13 },
    ],
    chatLines: [
      { userId: rheaId, text: 'Litton and Shanto laid a solid platform in Chattogram.' },
      { userId: kabirId, text: 'Rashid Khan vs Mustafizur Rahman is a bowling masterclass!' },
      { userId: vikramId, text: 'Gurbaz attacking early in the Afghanistan chase.' },
    ],
  });

  // 6) ODI: Ireland vs Zimbabwe
  const ireZim = getLineupsForMatch('ire-zim-odi');
  await seedMatchData({
    matchId: 'ire-zim-odi',
    balls: buildRealisticBalls({
      seed: 606,
      innings: 1,
      oversCount: 11,
      batters: ireZim.teamA,
      bowlers: ireZim.teamBBowlers,
      keeper: ireZim.keeperB,
      format: 'ODI',
    }),
    openInnings: 1,
    openOverNo: 12,
    leaderboard: [
      { userId: kabirId, points: 35 },
      { userId: vikramId, points: 26 },
      { userId: fanId, points: 22 },
      { userId: rheaId, points: 16 },
    ],
    chatLines: [
      { userId: kabirId, text: 'Paul Stirling finding crisp boundaries at Malahide.' },
      { userId: meeraId, text: 'Muzarabani extracting steep bounce off a good length!' },
    ],
  });

  // 7) ODI: Sri Lanka in New Zealand - 1st ODI (Jan 16; ODIs Jan 16, 19, 22)
  const slNz = getLineupsForMatch('sl-nz-odi');
  const slNzInn1 = buildRealisticBalls({
    seed: 707,
    innings: 1,
    oversCount: 50,
    batters: slNz.teamA,
    bowlers: slNz.teamBBowlers,
    keeper: slNz.keeperB,
    format: 'ODI',
  });
  const slNzInn1Runs = slNzInn1.reduce((acc, b) => acc + b.runsBat + b.extras, 0);
  await seedMatchData({
    matchId: 'sl-nz-odi',
    balls: [
      ...slNzInn1,
      ...buildRealisticBalls({
        seed: 708,
        innings: 2,
        oversCount: 12,
        batters: slNz.teamB,
        bowlers: slNz.teamABowlers,
        keeper: slNz.keeperA,
        format: 'ODI',
        maxTargetRuns: slNzInn1Runs + 1,
      }),
    ],
    openInnings: 2,
    openOverNo: 13,
    leaderboard: [
      { userId: meeraId, points: 38 },
      { userId: ananyaId, points: 29 },
      { userId: fanId, points: 23 },
      { userId: kabirId, points: 16 },
      { userId: vikramId, points: 13 },
    ],
    chatLines: [
      { userId: meeraId, text: 'Kusal Mendis and Nissanka put up a competitive Eden Park total.' },
      { userId: ananyaId, text: '2nd and 3rd ODIs follow on Jan 19 and Jan 22.' },
      { userId: rheaId, text: 'Will Young and Mark Chapman steering New Zealand steadily.' },
    ],
  });

  console.log(
    `[seed] complete (7 live matches featuring Dec 22 - Jan 21 international series${FORCE_RESET ? ', force-reset applied' : ''})`,
  );
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
