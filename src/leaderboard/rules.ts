import { BOSS, PRIEST, HUNTER, NIGHT, THROWER, bloodTargetForNight,
  hunterPressureForNight, bossLineupForNight, bossBloodDropletsForNight,
  getBloodDropletRange, throwerCapForNight } from '../data/balance.ts';
import type { RunStats } from '../types/game.ts';

export const GAME_VERSION = '0.1.0-score-1.1';
export const KINDS = ['spike', 'pitchfork', 'torch', 'thrower'] as const;
export type Kind = typeof KINDS[number];
export interface SpawnEvent { id: number; kind: Kind; event: 'spawn' | 'kill' }
export interface NightLog {
  night: number; outcome: 'coffin' | 'death' | 'dawn';
  hunters: Record<Kind, number>; captains: number; priests: number;
  spawnedCaptains: number; spawnedPriests: number; blood: number;
  events?: SpawnEvent[];
}
export interface Totals { score: number; nights: number; kills: number; blood: number }
export const emptyTotals = (): Totals => ({ score: 0, nights: 0, kills: 0, blood: 0 });
const integer = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

export function nightBounds(n: number) {
  const maxReg = Math.floor(NIGHT.durationSeconds * 1000 / hunterPressureForNight(n).spawnIntervalMs);
  const lineup = bossLineupForNight(n);
  const maxDrop = Math.round(getBloodDropletRange(n).max);
  const captainBlood = bossBloodDropletsForNight(BOSS.bloodDroplets, n);
  const priestBlood = bossBloodDropletsForNight(PRIEST.bloodDroplets, n);
  const maxBlood = maxReg * maxDrop + lineup.captains * captainBlood + lineup.priests * priestBlood;
  return { maxReg, maxDrop, maxBlood, captainBlood, priestBlood, lineup,
    target: bloodTargetForNight(n), minReg: Math.ceil(bloodTargetForNight(n) / maxDrop),
    envelope: 200 * n + maxReg * (n < THROWER.firstNight ? 20 : 30)
      + lineup.captains * 200 + lineup.priests * 400 + maxBlood * 5 };
}

/** Validates identities and the simultaneous thrower cap, including turnover. */
function verifyEvents(log: NightLog): boolean {
  if (log.events === undefined) return false;
  const hardLimit = Math.floor(NIGHT.durationSeconds * 1000 / HUNTER.minimumSpawnIntervalMs) + 1;
  if (!Array.isArray(log.events) || log.events.length > hardLimit * 2) throw Error('Spawn log is too large.');
  const alive = new Map<number, Kind>(), seen = new Set<number>();
  const killed = { spike: 0, pitchfork: 0, torch: 0, thrower: 0 };
  let throwers = 0;
  for (const e of log.events) {
    if (!e || !integer(e.id) || !KINDS.includes(e.kind)) throw Error('Invalid spawn event.');
    if (e.event === 'spawn') {
      if (seen.has(e.id) || seen.size >= hardLimit) throw Error('Duplicate or impossible spawn.');
      seen.add(e.id); alive.set(e.id, e.kind);
      if (e.kind === 'thrower' && ++throwers > throwerCapForNight(log.night)) throw Error('Impossible thrower lineup.');
    } else if (e.event === 'kill') {
      if (alive.get(e.id) !== e.kind) throw Error('Kill has no matching live spawn.');
      alive.delete(e.id); killed[e.kind]++;
      if (e.kind === 'thrower') throwers--;
    } else throw Error('Invalid spawn event.');
  }
  if (KINDS.some(kind => killed[kind] !== log.hunters[kind])) throw Error('Kill log mismatch.');
  return true;
}

export function evaluateNight(log: NightLog): Totals & { nearEnvelope: boolean; exceeded: boolean } {
  if (!log || !integer(log.night) || log.night < 1 || !['coffin','death','dawn'].includes(log.outcome)
      || !log.hunters || !KINDS.every(k => integer(log.hunters[k]))
      || ![log.captains, log.priests, log.spawnedCaptains, log.spawnedPriests, log.blood].every(integer)) throw Error('Invalid night summary.');
  const b = nightBounds(log.night);
  const regular = KINDS.reduce((a,k) => a + log.hunters[k], 0);
  // The v1.1 soft envelope is reviewable, not a rejection cap. The global
  // fastest configured spawn cadence is the loose hard impossibility bound.
  const hardReg = Math.floor(NIGHT.durationSeconds * 1000 / HUNTER.minimumSpawnIntervalMs) + 1;
  if (regular > hardReg) throw Error('Impossible regular kill count.');
  if (log.night < THROWER.firstNight && log.hunters.thrower) throw Error('Throwers cannot spawn on night 1.');
  if (log.spawnedCaptains > b.lineup.captains || log.spawnedPriests > b.lineup.priests
      || log.captains > log.spawnedCaptains || log.priests > log.spawnedPriests) throw Error('Impossible boss lineup.');
  if ((log.spawnedCaptains || log.spawnedPriests) && (regular * b.maxDrop < b.target || log.blood < b.target))
    throw Error('Boss spawned before the blood quota was collected.');
  const bloodBound = regular * b.maxDrop + log.captains * b.captainBlood + log.priests * b.priestBlood;
  if (log.blood > bloodBound) throw Error('Blood exceeds the claimed kills.');
  if (log.outcome === 'coffin' && (regular < b.minReg || log.blood < b.target
      || log.captains !== b.lineup.captains || log.priests !== b.lineup.priests)) throw Error('Incomplete coffin night.');
  const verified = verifyEvents(log);
  const nights = log.outcome === 'coffin' ? 1 : 0;
  const score = nights * 200 * log.night + regular * 20
    + (verified ? log.hunters.thrower * 10 : 0) + log.captains * 200 + log.priests * 400 + log.blood * 5;
  if (!integer(score)) throw Error('Score exceeds safe integer precision.');
  const envelope = nights ? b.envelope : b.maxReg * (log.night < THROWER.firstNight ? 20 : 30)
    + log.captains * 200 + log.priests * 400
    + (b.maxReg * b.maxDrop + log.captains * b.captainBlood + log.priests * b.priestBlood) * 5;
  return { score, nights, kills: regular + log.captains + log.priests, blood: log.blood,
    nearEnvelope: score >= envelope * 0.9, exceeded: regular > b.maxReg + 1 || score > envelope + 30 + b.maxDrop * 5 };
}

/** Local end-screen score; real gameplay always records the spawn/kill log. */
export function scoreStats(stats: RunStats): Totals {
  const regular = Object.values(stats.hunters).reduce((a,b) => a+b,0);
  const bosses = Object.values(stats.bosses).reduce((a,b) => a+b,0);
  return { score: 100 * stats.nightsSurvived * (stats.nightsSurvived + 1)
    + regular * 20 + stats.hunters.thrower * 10 + (bosses - stats.bosses.priest) * 200
    + stats.bosses.priest * 400 + stats.bloodCollected * 5,
    nights: stats.nightsSurvived, kills: regular + bosses, blood: stats.bloodCollected };
}
