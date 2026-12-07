CREATE TABLE IF NOT EXISTS scores (
  env TEXT NOT NULL CHECK(env IN ('prod','preview')),
  nickname_norm TEXT NOT NULL, nickname_display TEXT NOT NULL,
  score INTEGER NOT NULL, nights INTEGER NOT NULL, kills INTEGER NOT NULL, blood INTEGER NOT NULL,
  flagged INTEGER NOT NULL DEFAULT 0, game_version TEXT NOT NULL, week_key TEXT NOT NULL,
  updated_at INTEGER NOT NULL, PRIMARY KEY(env,nickname_norm)
);
CREATE INDEX IF NOT EXISTS scores_rank ON scores(env,score DESC);
CREATE INDEX IF NOT EXISTS scores_week ON scores(env,week_key,score DESC);
CREATE TABLE IF NOT EXISTS weekly_scores (
  env TEXT NOT NULL CHECK(env IN ('prod','preview')), nickname_norm TEXT NOT NULL, nickname_display TEXT NOT NULL,
  score INTEGER NOT NULL, nights INTEGER NOT NULL, kills INTEGER NOT NULL, blood INTEGER NOT NULL,
  flagged INTEGER NOT NULL DEFAULT 0, game_version TEXT NOT NULL, week_key TEXT NOT NULL,
  updated_at INTEGER NOT NULL, PRIMARY KEY(env,week_key,nickname_norm)
);
CREATE INDEX IF NOT EXISTS weekly_rank ON weekly_scores(env,week_key,score DESC);
CREATE TABLE IF NOT EXISTS runs (
  env TEXT NOT NULL, token TEXT NOT NULL, session TEXT NOT NULL,
  expires_at INTEGER NOT NULL, state TEXT NOT NULL, PRIMARY KEY(env,token)
);
CREATE INDEX IF NOT EXISTS runs_expiry ON runs(expires_at);
CREATE TABLE IF NOT EXISTS rate_limits (
  env TEXT NOT NULL, bucket TEXT NOT NULL, count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL, PRIMARY KEY(env,bucket)
);
CREATE INDEX IF NOT EXISTS rate_expiry ON rate_limits(expires_at);
