# Combined-score leaderboard (formula v1.1)

The game shows the result immediately. A remembered nickname saves in the
background; a first-time player enters a nickname in the gothic save card.
The corner indicator never blocks navigation. Saving is acknowledged only by
the API, and failures retain their actual reason. Retry is reserved for network,
429 and 5xx failures. Both result and menu screens open the top-50 All-time and
Weekly boards; every row includes nights, kills and collected blood.

## Score and checkpoints

Score is `200 * sum(1..nightsSurvived) + kills + 5 * bloodCollected`.
Melee kills earn 20, validated throwers 30, each Captain variant 200, and Priests
400. Without a spawn/kill log, throwers earn 20. An unfinished death/dawn night
still earns kills and blood but no completion bonus. Coffin entry checkpoints
the completed night; the local tally credits it after the existing outro.

`ScoreRun` is constructed at `GameScene.startPlaying`, beside the actual clock
start, never on Play or during the cinematic. It records bounded per-night
spawn/kill identities, boss counts and collected blood. Requests are serialized
per run, so an older run cannot mutate a newly started run.

The server issues a cryptographically random token, stores its session digest
and expiry in `runs`, and binds it to a random per-run browser session proof sent
in the request body. The proof stays in the run object, never persistent browser
storage, and works when cross-site iframes block third-party cookies. The server
also supports an HttpOnly SameSite=Strict cookie (Secure on HTTPS) for cookie-based
callers. No new signing secret is required. Tokens expire after 24h.
A database write transaction validates and consumes the token atomically with
the score write. A failed write rolls everything back. Replaying a consumed
token is rejected. Repeating the identical latest checkpoint after a lost ACK
does not add credit twice.

Server receive times enforce an 8-second minimum between night ends and from
the matching night start. There is no maximum checkpoint gap: paused/background
tabs work while the token remains valid. Durations below 54% of the configured
night are review-flagged, not rejected above the 8-second floor. This is an
abuse heuristic, not authoritative simulation; slow-motion play remains a known
limit. Network delays also limit what wall-clock timing can prove.

All spawn, blood and lineup bounds come from `src/data/balance.ts`. Impossible
identities, night-1 throwers, unsupported boss lineups, blood beyond claimed
kills, insufficient completed-night quota and score mismatches are rejected.
The configured per-night envelope is soft: a one-tick `maxReg + 1` edge is
accepted; exceeding that allowance is saved and flagged within the hard
configured spawn floor. Three nights at >=90% of the envelope also flag review.
Flagged scores appear immediately. Public projections never include `flagged`,
tokens, session digests, internal keys or version fields. Authenticated owner
review/hide UI is a documented follow-up; no unauthenticated admin endpoint is
provided. Dotan can inspect the internal flag using his existing database access.

## Storage and deployment

`api/_lib/store.ts` and `migration.sql` are self-contained and have no game
imports. The tiny interface is `migrate`, `submitScore`, `topAllTime`,
`topWeekly`. Production uses the installed `@libsql/client/web` entry point;
tests inject the Node client's `file::memory:` database. Tests never call
`database()` and never require credentials.

Required existing Vercel variables (names only): `TURSO_DATABASE_URL`,
`TURSO_AUTH_TOKEN`. `VERCEL_ENV === production` selects `prod`; every other
value selects `preview`. No env values or driver errors are logged. No new env
variable, Vercel change, deployment, share URL or bypass is needed by this PR.

The idempotent SQL migration is included in each function bundle and memoized
on first use. Failures clear the promise so a later call can retry. API route
files under `api/` are Vercel Node functions, separate from Vite's static `dist`.
The function region is `dub1`. Existing Git deployment restrictions and security
headers stay intact. A static-only/itch host can play the game but has no online
API; saving reports that verification is unavailable.

`scores` keeps one all-time best per `(env, nickname_norm)`, updating all metadata
only for a strictly higher score. `weekly_scores` independently keeps the best
per `(env, week_key, nickname_norm)`, so a new week's lower score can rank even
when it cannot replace the all-time best. Weeks are ISO UTC week-years. A run
belongs to its submission week. NFKC, case folding, collapsed whitespace and
removed Hebrew niqqud/cantillation deduplicate nicknames.

Retention is explicit: at most 10,000 all-time names per environment, 10,000
names per environment per retained week, and only current/previous week
partitions after submission cleanup. Low ranked names beyond that bound may
lose their personal best. There are at most 10,000 run records total and 20,000
hashed rate buckets total. Used run records remain only until token expiry;
rate buckets expire after one minute. Start/checkpoint/submit clean expired
records inside transactions; idle expired rows remain within these fixed caps.
At capacity, admission fails with 429 rather than growing state. Submit limits
are 5/min per IP, session and token; start limits are 10/min per IP/session.

For an owner-requested nickname deletion, remove its normalized key from both
`scores` and `weekly_scores`, scoped to the chosen environment. There is no
public deletion API or owner identity inferred from a nickname. Nicknames and
score breakdowns are public; players should use a nickname rather than personal
information. No IP addresses are stored in plaintext.

## Reuse and verification

The supplied BeatEmPie #79 diff at
`03ca465cd4032b385ad09ffaeaeb1cfd439a5e80` informed the optimistic UX only.
No sibling source, configuration, security logic or art was copied. Its Redis
adapter shape bug is covered here by real local libSQL storage tests; GT updates,
retention, resize ordering, rejected-token retry behavior, and consent overlap
are explicit regression checks. The storage layer intentionally remains local;
no shared package has been created or published.

Reuse research: installed libSQL README/exports and MIT license, repository
`PROVENANCE.md`, the personal BeatEmPie/Count-Dawn checkouts, and Orbital-Breach
staging (`4bf93a2cdd6bb8c2b3fffb7bb9f85cb1383d1a8e`) were checked. Orbital uses
an Express server and express-rate-limit, not a suitable Vercel SQL adapter.
`DotanVG/game-kit` was absent locally and unavailable through authenticated
repository lookup. The maintained official
[libSQL client](https://github.com/tursodatabase/libsql-client-ts) was selected
over adapting BEP's Redis store or adding an ORM: it matches the required Turso
backend, exposes transactions and avoids another adapter/security dependency.
Production dependency audit passed. Vercel route/region/bundle configuration was
checked against [official configuration documentation](https://vercel.com/docs/project-configuration/vercel-json).
The advisory sibling drift check was run: the intentional config additions are
API lint coverage and Ireland-region function/SQL bundling. Existing Count Dawn
headers, origins, analytics settings and Git deployment restrictions were kept.

The frozen `tests/fixtures/leaderboard-golden.json` records the document's exact
44,190 / 41,865 / 57,770 / 14,570 runs. Tests replay those logs through the score
evaluator and real local-libSQL API service. Runtime QA uses headless Chromium,
a local production build, intercepted API responses, and controlled game-over
stats; it is not a real Turso, real-device or Vercel-preview validation.
