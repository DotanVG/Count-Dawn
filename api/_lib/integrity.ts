import { createHash, randomBytes } from 'node:crypto';
import type { Client, Transaction } from '@libsql/client/web';
import { createStore, weekKey, type Environment } from './store.js';
import { evaluateNight, emptyTotals, GAME_VERSION, type NightLog, type Totals } from '../../src/leaderboard/rules.js';
import { NIGHT } from '../../src/data/balance.js';
import { displayName, normalizeName, nicknameError } from '../../src/leaderboard/nickname.js';

const TTL = 24 * 60 * 60 * 1000;
const MAX_ACTIVE = 10_000, MAX_RATES = 20_000;
// 60 GETs/min per IP: enough for page load and refresh, tight against scrape/DoS.
const GET_LEADERBOARD_LIMIT = 60;
interface State extends Totals {
  night: number; startedAt: number; lastEnd: number; ended: boolean; used: boolean;
  near: number; flagged: boolean; lastHash: string; version: string; submitReceipt?: string;
}
export class Rejection extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const json = (body: unknown, status = 200, headers: Record<string,string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type':'application/json', 'cache-control':'no-store', ...headers } });

/** No process-local security state: transactions serialize parallel checkpoints/submits. */
export function createService(db: Client, env: Environment, now: () => number = Date.now) {
  const store = createStore(db);
  async function transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    await store.migrate();
    const tx = await db.transaction('write');
    try { const value = await work(tx); await tx.commit(); return value; }
    catch (error) { await tx.rollback(); throw error; }
    finally { tx.close(); }
  }
  async function clean(tx: Transaction, at: number) {
    await tx.execute({sql:'DELETE FROM runs WHERE expires_at<=?',args:[at]});
    await tx.execute({sql:'DELETE FROM rate_limits WHERE expires_at<=?',args:[at]});
  }
  async function rate(tx: Transaction, bucket: string, limit: number, at: number) {
    const key = digest(bucket);
    const existing = await tx.execute({sql:'SELECT count FROM rate_limits WHERE env=? AND bucket=?',args:[env,key]});
    if (!existing.rows.length) {
      const count = await tx.execute('SELECT count(*) AS n FROM rate_limits');
      if (Number(count.rows[0].n) >= MAX_RATES) throw new Rejection(429,'Leaderboard busy. Try again shortly.');
    }
    const result = await tx.execute({sql:`INSERT INTO rate_limits(env,bucket,count,expires_at) VALUES(?,?,1,?)
      ON CONFLICT(env,bucket) DO UPDATE SET count=count+1 RETURNING count`,args:[env,key,at+60000]});
    return Number(result.rows[0].count) <= limit;
  }
  async function load(tx: Transaction, token: unknown, session: string, at: number) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Rejection(401,'Run token is missing or expired.');
    const result = await tx.execute({sql:'SELECT session,state FROM runs WHERE env=? AND token=? AND expires_at>?',args:[env,token,at]});
    const row = result.rows[0];
    if (!row || row.session !== digest(session)) throw new Rejection(401,'Run token is missing or expired.');
    const state = JSON.parse(String(row.state)) as State;
    return {token,state};
  }
  async function persist(tx: Transaction, token: string, state: State) {
    await tx.execute({sql:'UPDATE runs SET state=? WHERE env=? AND token=?',args:[JSON.stringify(state),env,token]});
  }
  async function handle(request: Request, ip = 'local'): Promise<Response> {
    try {
      const url = new URL(request.url), action = url.pathname.split('/').pop();
      if (action === 'leaderboard') {
        if (request.method !== 'GET') return json({error:'Use GET.'},405,{allow:'GET'});
        const range = url.searchParams.get('range') ?? 'all';
        if (!['all','week'].includes(range)) return json({error:'Unknown board.'},400);
        const at = now();
        const allowed = await transaction(async tx => {
          await clean(tx,at);
          return rate(tx,`leaderboard-ip:${ip}`,GET_LEADERBOARD_LIMIT,at);
        });
        if (!allowed) return json({error:'Too many requests. Try again shortly.'},429,{'retry-after':'60'});
        const week = weekKey(at);
        return json({entries:range === 'all' ? await store.topAllTime(env) : await store.topWeekly(env,week),range,week});
      }
      if (request.method !== 'POST') return json({error:'Use POST.'},405,{allow:'POST'});
      if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) return json({error:'Use the game origin.'},403);
      const raw = await request.text();
      if (raw.length > 32000) return json({error:'Request too large.'},413);
      let body: Record<string,unknown>;
      try { body = JSON.parse(raw); } catch { return json({error:'Invalid JSON.'},400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error:'Invalid body.'},400);
      const at = now();
      const cookie = /(?:^|;\s*)cd_session=([a-f0-9]{64})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1];
      if (body.session !== undefined && (typeof body.session !== 'string' || !/^[a-f0-9]{64}$/.test(body.session)))
        return json({error:'Invalid browser session.'},400);
      const browserSession = body.session as string | undefined;
      if (action === 'start') {
        if (body.version !== GAME_VERSION) return json({error:'Reload the game to update.'},400);
        const session = browserSession ?? cookie ?? randomBytes(32).toString('hex');
        const result = await transaction(async tx => {
          await clean(tx,at);
          if (!await rate(tx,`start-ip:${ip}`,10,at) || !await rate(tx,`start-session:${session}`,10,at)) return null;
          const count = await tx.execute('SELECT count(*) AS n FROM runs');
          if (Number(count.rows[0].n) >= MAX_ACTIVE) return null;
          const token = randomBytes(32).toString('hex');
          const state: State = {...emptyTotals(),night:1,startedAt:at,lastEnd:at,ended:false,used:false,near:0,flagged:false,lastHash:'',version:GAME_VERSION};
          await tx.execute({sql:'INSERT INTO runs(env,token,session,expires_at,state) VALUES(?,?,?,?,?)',args:[env,token,digest(session),at+TTL,JSON.stringify(state)]});
          return token;
        });
        return result ? json({token:result},200,{'set-cookie':`cd_session=${session}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=86400${url.protocol === 'https:' ? '; Secure' : ''}`})
          : json({error:'Too many runs. Try again shortly.'},429,{'retry-after':'60'});
      }
      if (!['checkpoint','submit'].includes(action ?? '')) return json({error:'Unknown endpoint.'},404);
      const result = await transaction(async tx => {
        await clean(tx,at);
        // Rate counters commit even when admission is refused.
        const permitted = await rate(tx,`${action}-ip:${ip}`,action === 'submit' ? 5 : 60,at);
        const tokenRate = await rate(tx,`${action}-token:${String(body.token).slice(0,80)}`,action === 'submit' ? 5 : 30,at);
        const sessionRate = await rate(tx,`${action}-session:${browserSession ?? cookie ?? 'missing'}`,action === 'submit' ? 5 : 60,at);
        if (!permitted || !tokenRate || !sessionRate) return json({error:'Too many requests. Try again shortly.'},429,{'retry-after':'60'});
        let loaded;
        try { loaded = await load(tx,body.token,browserSession ?? cookie ?? '',at); }
        catch (error) { if (error instanceof Rejection) return json({error:error.message},error.status); throw error; }
        const {token,state} = loaded;
        if (state.used) {
          const sameSubmission = action === 'submit' && typeof body.nickname === 'string' &&
            !nicknameError(body.nickname) && body.score === state.score &&
            state.submitReceipt === digest(displayName(body.nickname));
          return sameSubmission ? json({ok:true}) : json({error:'This run has already been saved.'},409);
        }
        if (action === 'checkpoint') {
          const hash = digest(JSON.stringify(body));
          if (state.lastHash === hash) return json({ok:true}); // lost-ACK retry, no double credit
          if (body.event === 'start') {
            if (state.version.endsWith(':finished') || !state.ended || body.night !== state.night + 1) return json({error:'Night start is out of order.'},409);
            state.night++; state.startedAt=at; state.ended=false;
          } else if (body.event === 'end') {
            if (state.ended) return json({error:'Night already checkpointed.'},409);
            const log = body.log as NightLog;
            if (log?.night !== state.night) return json({error:'Night checkpoint is out of order.'},400);
            if (at-state.startedAt < 8000 || at-state.lastEnd < 8000) return json({error:'Night checkpoints are less than 8 seconds apart.'},400);
            let value;
            try { value=evaluateNight(log); } catch (error) { return json({error:(error as Error).message},400); }
            for (const field of ['score','nights','kills','blood'] as const) state[field]+=value[field];
            if (!Number.isSafeInteger(state.score)) return json({error:'Score exceeds safe integer precision.'},400);
            if (value.nearEnvelope) state.near++;
            // Half-speed wall gaps are suspicious, never rejected above the loose 8s floor.
            if (at-state.startedAt < NIGHT_REVIEW_MS || value.exceeded || state.near >= 3) state.flagged=true;
            state.lastEnd=at; state.ended=true;
            // Only death/dawn makes the run submittable (coffin must continue).
            if (log.outcome !== 'coffin') state.lastHash='terminal';
          } else return json({error:'Unknown checkpoint.'},400);
          const terminal = state.lastHash === 'terminal';
          state.lastHash=hash;
          if (terminal) state.version=`${GAME_VERSION}:finished`;
          await persist(tx,token,state);
          return json({ok:true});
        }
        const problem = nicknameError(body.nickname);
        if (problem) return json({error:problem},400);
        if (!state.ended || state.version !== `${GAME_VERSION}:finished`) return json({error:'Finish the run before saving.'},400);
        if (body.score !== state.score) return json({error:'Score does not match the night checkpoints.'},400);
        await store.submitScore({env,nickname_norm:normalizeName(body.nickname as string),nickname_display:displayName(body.nickname as string),
          score:state.score,nights:state.nights,kills:state.kills,blood:state.blood,flagged:Number(state.flagged),
          game_version:GAME_VERSION,week_key:weekKey(at),updated_at:at},tx);
        state.used=true;
        // Commit the receipt with the score, so a lost success response can be acknowledged without another write.
        state.submitReceipt=digest(displayName(body.nickname as string));
        await persist(tx,token,state);
        return json({ok:true});
      });
      return result;
    } catch (error) {
      // Deliberately never log driver errors: they can contain connection details.
      return error instanceof Rejection ? json({error:error.message},error.status)
        : json({error:'Leaderboard is unavailable. Please try again.'},503);
    }
  }
  return {handle,store};
}
// Review-only heuristic; admission has no maximum wall gap (background tabs work).
const NIGHT_REVIEW_MS = NIGHT.durationSeconds * 1000 * 0.54;
