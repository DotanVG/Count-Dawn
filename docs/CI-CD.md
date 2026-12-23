# Count Dawn: CI/CD

![CI/CD flow for Count Dawn](ci-cd.svg)

> Snapshot: 2026-12-19. Inspected `staging` at `6bfa379e32fd`. This page describes the observed process; it does not define new checks or deploy rules.

## What runs and where

### Trigger

- Pull request or push to main/staging.

### CI · two Node versions

- Ubuntu: Node 22.13 and 24 run in parallel.
- Install → audit → lint → types → API import smoke.
- Node unit tests → Vite build; no Playwright in this workflow.

### CD · Vercel

- staging → test site; main → live game and score API.
- Turso stores leaderboard data; the API import checks do not use it.

### Other channels

- itch.io: manually uploaded wrapper loads the live Vercel game.
- Kamario: permitted embed; no publish job in this workflow.

## Operational notes

Tests cover round rules, dash, orientation, leaderboard logic and iframe policies. The workflow imports leaderboard and checkpoint/start/submit handlers without secrets; this is not a test of live Turso. A static ZIP is an alternative to the embed wrapper and does not update itself. The branch allowlist in `vercel.json` takes precedence over broader wording in the old README.

Sources: .github/workflows/ci.yml · tests/ · vercel.json · itch/

## Source of truth

- [`.github/workflows/ci.yml`](https://github.com/DotanVG/Count-Dawn/blob/staging/.github/workflows/ci.yml)
- [`package.json`](https://github.com/DotanVG/Count-Dawn/blob/staging/package.json)
- [`vercel.json`](https://github.com/DotanVG/Count-Dawn/blob/staging/vercel.json)
- [GitHub Actions history](https://github.com/DotanVG/Count-Dawn/actions)
