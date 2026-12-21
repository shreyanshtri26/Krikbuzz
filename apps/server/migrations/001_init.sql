-- Krikbuzz Live initial schema
-- Reconciles ARCHITECTURE.md §5 (bcrypt cost 12, unique ball seq, prediction locking)

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext UNIQUE NOT NULL,
  password_hash text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id text PRIMARY KEY,
  team_a text NOT NULL,
  team_b text NOT NULL,
  team_a_short text NOT NULL DEFAULT 'IND',
  team_b_short text NOT NULL DEFAULT 'AUS',
  format text NOT NULL DEFAULT 'T20' CHECK (format IN ('TEST', 'ODI', 'T20')),
  series text NOT NULL DEFAULT 'Bilateral Series',
  venue text NOT NULL DEFAULT 'Wankhede Stadium, Mumbai',
  total_overs smallint NOT NULL DEFAULT 20,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'completed')),
  next_seq integer NOT NULL DEFAULT 1,
  score_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balls (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  over_no smallint NOT NULL CHECK (over_no >= 1),
  ball_in_over smallint NOT NULL CHECK (ball_in_over >= 0),
  is_legal boolean NOT NULL,
  batter text NOT NULL,
  bowler text NOT NULL,
  runs_bat smallint NOT NULL DEFAULT 0 CHECK (runs_bat >= 0),
  extras smallint NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type text CHECK (extra_type IN ('wd', 'nb', 'b', 'lb') OR extra_type IS NULL),
  is_wicket boolean NOT NULL DEFAULT false,
  dismissal text,
  shot_zone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);

CREATE TABLE IF NOT EXISTS overs (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  over_no smallint NOT NULL CHECK (over_no >= 1),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'locked', 'completed')),
  PRIMARY KEY (match_id, innings, over_no)
);

CREATE TABLE IF NOT EXISTS over_results (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  over_no smallint NOT NULL CHECK (over_no >= 1),
  runs smallint NOT NULL CHECK (runs >= 0),
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  scored_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, innings, over_no)
);

CREATE TABLE IF NOT EXISTS predictions (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  over_no smallint NOT NULL CHECK (over_no >= 1),
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, user_id, innings, over_no)
);

CREATE INDEX IF NOT EXISTS idx_predictions_scoring ON predictions (match_id, innings, over_no);

CREATE TABLE IF NOT EXISTS leaderboard (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points integer NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_rank ON leaderboard (match_id, points DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text text NOT NULL,
  moderation text NOT NULL DEFAULT 'ok' CHECK (moderation IN ('ok', 'flagged')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_id_desc ON chat_messages (match_id, id DESC);

CREATE TABLE IF NOT EXISTS commentary (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  line text NOT NULL,
  source text NOT NULL CHECK (source IN ('llm', 'template')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);

CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  highlights jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, innings)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text PRIMARY KEY,
  keys jsonb NOT NULL,
  match_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
