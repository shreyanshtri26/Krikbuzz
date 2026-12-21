import crypto from 'node:crypto';
import { Router } from 'express';
import {
  formatBallWire,
  getAllInningsScores,
  getBallsSince,
  getMatchById,
  getOverStatus,
  listMatches,
} from '../../infra/repos/balls.js';
import { getCachedBallsSince, getScoreboardCache } from '../../infra/cache.js';
import { getInningsSummaries } from '../../infra/repos/commentary.js';
import { matchTools } from '../../infra/llm/tools.js';
import { overOf } from '../../domain/overs.js';
import { AppError } from '../middleware/errorHandler.js';
import type { ScoreSnapshot } from '../../domain/scoreboard.js';

export const matchesRouter = Router();

matchesRouter.get('/matches', async (_req, res, next) => {
  try {
    const [rows, inningsMap] = await Promise.all([listMatches(), getAllInningsScores()]);
    const enriched = await Promise.all(
      rows.map(async (m) => {
        const cached = await getScoreboardCache<ScoreSnapshot>(m.id);
        return {
          id: m.id,
          teams: {
            a: m.team_a,
            b: m.team_b,
            aShort: m.team_a_short,
            bShort: m.team_b_short,
          },
          format: m.format,
          series: m.series,
          venue: m.venue,
          totalOvers: m.total_overs,
          status: m.status,
          sessionNote: m.session_note,
          score: cached ?? m.score_snapshot,
          inningsScores: inningsMap.get(m.id) ?? [],
          nextSeq: m.next_seq,
        };
      }),
    );

    res.setHeader('Cache-Control', 'public, max-age=1');
    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/matches/:id/balls', async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const since = Math.max(0, Number.parseInt(String(req.query.since ?? '0'), 10) || 0);

    const match = await getMatchById(matchId);
    if (!match) {
      next(new AppError(404, 'match_not_found', 'Match not found'));
      return;
    }

    // Try Redis ZSET cache first, fall through to Postgres
    const cached = await getCachedBallsSince(matchId, since);
    const balls =
      cached && cached.length > 0
        ? cached
        : (await getBallsSince(matchId, since)).map((b) => formatBallWire(b));

    const lastSeq = balls.length > 0 ? balls[balls.length - 1].seq : since;
    const etag = `"${crypto.createHash('md5').update(`${matchId}:${since}:${lastSeq}:${balls.length}`).digest('hex')}"`;
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }

    res.json({ balls });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/matches/:id/scorecard', async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const match = await getMatchById(matchId);
    if (!match) {
      next(new AppError(404, 'match_not_found', 'Match not found'));
      return;
    }

    const [scoreboard, batting, bowling, wickets, summaries] = await Promise.all([
      matchTools.get_scoreboard(matchId),
      matchTools.get_batting_stats(matchId),
      matchTools.get_bowling_stats(matchId),
      matchTools.get_wickets(matchId),
      getInningsSummaries(matchId),
    ]);

    const currentScore =
      'current' in scoreboard && scoreboard.current
        ? scoreboard.current
        : match.score_snapshot;
    const currentInnings = currentScore?.innings ?? 1;
    const currentOver = overOf(currentScore?.legalBalls ?? 0);
    const currentOverStatus = await getOverStatus(matchId, currentInnings, currentOver);
    const targetOver = currentOverStatus === 'locked' || currentOverStatus === 'completed'
      ? currentOver + 1
      : currentOver;
    const targetOverStatus =
      targetOver === currentOver
        ? (currentOverStatus ?? 'open')
        : ((await getOverStatus(matchId, currentInnings, targetOver)) ?? 'open');

    res.json({
      match: {
        id: match.id,
        teams: {
          a: match.team_a,
          b: match.team_b,
          aShort: match.team_a_short,
          bShort: match.team_b_short,
        },
        format: match.format,
        series: match.series,
        venue: match.venue,
        totalOvers: match.total_overs,
        status: match.status,
        sessionNote: match.session_note,
      },
      scoreboard,
      batting: batting.stats,
      bowling: bowling.stats,
      wickets: wickets.wickets,
      summaries,
      predictionWindow: {
        innings: currentInnings,
        over: targetOver,
        status: targetOverStatus,
      },
    });
  } catch (err) {
    next(err);
  }
});
