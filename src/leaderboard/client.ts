import { GAME_VERSION, type Kind, type NightLog, type SpawnEvent, type Totals } from './rules.js';
import { nicknameError } from './nickname.js';
import { saveStore } from '../platform/saveStore.js';

export interface Result { ok: boolean; message: string; retry: boolean; status?: number }
export const transientStatus = (status: number): boolean => status === 429 || status >= 500;
export async function post(path: string, body: unknown): Promise<Record<string,unknown>> {
  const response = await fetch(`/api/run/${path}`, {method:'POST',credentials:'same-origin',
    headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  let data: Record<string,unknown> = {};
  try { data = await response.json(); } catch { /* status still controls retry */ }
  if (!response.ok) throw new ApiError(response.status, typeof data?.error === 'string' ? data.error : 'Leaderboard is unavailable.');
  if (!data || typeof data !== 'object' || (path === 'start' ? typeof data.token !== 'string' : data.ok !== true))
    throw new ApiError(503,'The leaderboard did not acknowledge this request. Please try again.');
  return data;
}
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status=status; }
}
export function errorResult(error: unknown): Result {
  return error instanceof ApiError ? {ok:false,message:error.message,retry:transientStatus(error.status),status:error.status}
    : {ok:false,message:'Connection lost. Please try again.',retry:true};
}
const blankHunters = () => ({spike:0,pitchfork:0,torch:0,thrower:0});

/** Owns one run, one night log and one serialized request chain. No global run race. */
export class ScoreRun {
  // Per-run proof also works when an iframe blocks third-party cookies.
  private readonly session = [...crypto.getRandomValues(new Uint8Array(32))].map(n=>n.toString(16).padStart(2,'0')).join('');
  private token: string | null = null;
  private queue: Promise<void>;
  private problem: unknown = null;
  private ids = new WeakMap<object,number>();
  private nextId = 0;
  private hunters = blankHunters();
  private events: SpawnEvent[] = [];
  private captains = 0; private priests = 0; private spawnedCaptains = 0; private spawnedPriests = 0;
  private blood = 0; private night = 1;
  private overflow = false;

  constructor() {
    // Constructed only at startPlaying, never menu/Play/cinematic/save time.
    this.queue = post('start',{version:GAME_VERSION,session:this.session}).then(data => {
      if (typeof data.token !== 'string') throw new ApiError(503,'Leaderboard is unavailable.');
      this.token=data.token;
    }).catch(error => { this.problem=error; });
  }
  private enqueue(body: Record<string,unknown>): void {
    this.queue=this.queue.then(async () => {
      if (this.problem || !this.token) return;
      // One retry with identical payload permits a lost acknowledgement without double credit.
      try { await post('checkpoint',{...body,token:this.token,session:this.session}); }
      catch (error) {
        if (!errorResult(error).retry) throw error;
        await post('checkpoint',{...body,token:this.token,session:this.session});
      }
    }).catch(error => { this.problem=error; });
  }
  startNight(night: number): void {
    this.night=night; this.ids=new WeakMap(); this.nextId=0; this.events=[]; this.hunters=blankHunters();
    this.captains=0;this.priests=0;this.spawnedCaptains=0;this.spawnedPriests=0;this.blood=0;
    if (night > 1) this.enqueue({event:'start',night});
  }
  spawn(actor: object, kind: Kind): void {
    const id=++this.nextId;this.ids.set(actor,id);this.record({id,kind,event:'spawn'});
  }
  kill(actor: object, kind: Kind): void {
    this.hunters[kind]++;
    const id=this.ids.get(actor);
    if (id === undefined) {this.overflow=true;return;}
    this.record({id,kind,event:'kill'});
  }
  private record(event: SpawnEvent): void {
    // 32KB request ceiling and configured spawn floor bound normal logs below 200.
    if (this.events.length >= 256) {this.overflow=true;return;}
    this.events.push(event);
  }
  bossSpawn(priest: boolean): void { if (priest) this.spawnedPriests++; else this.spawnedCaptains++; }
  bossKill(priest: boolean): void { if (priest) this.priests++; else this.captains++; }
  collect(amount: number): void { this.blood+=amount; }
  endNight(outcome: NightLog['outcome']): void {
    if (this.overflow) {this.problem=new ApiError(400,'This run has an incomplete event log.');return;}
    const log: NightLog={night:this.night,outcome,hunters:{...this.hunters},captains:this.captains,priests:this.priests,
      spawnedCaptains:this.spawnedCaptains,spawnedPriests:this.spawnedPriests,blood:this.blood,events:[...this.events]};
    this.enqueue({event:'end',log});
  }
  async submit(nickname: string, score: number): Promise<Result> {
    const problem=nicknameError(nickname);
    if (problem) return {ok:false,message:problem,retry:false};
    await this.queue;
    if (this.problem || !this.token) return {...errorResult(this.problem),retry:false,
      message:`Run could not be verified: ${errorResult(this.problem).message}`};
    try { await post('submit',{token:this.token,session:this.session,nickname,score});return {ok:true,message:'Saved to the leaderboard.',retry:false}; }
    catch(error) {return errorResult(error);}
  }
}

export class SaveState {
  phase: 'ready'|'saving'|'saved'|'failed' = 'ready';
  result: Result | null = null;
  private listeners = new Set<()=>void>();
  private send: (name: string) => Promise<Result>;
  nickname = '';
  constructor(send: (name:string)=>Promise<Result>) {this.send=send;}
  subscribe(listener:()=>void) {this.listeners.add(listener);return ()=>this.listeners.delete(listener);}
  start(name:string): boolean {
    if (this.phase==='saving' || this.phase==='saved' || (this.phase==='failed' && !this.result?.retry)) return false;
    const problem=nicknameError(name);
    if(problem){this.result={ok:false,message:problem,retry:false};this.emit();return false;}
    this.nickname=name;this.phase='saving';this.result=null;this.emit();
    void this.send(name).catch(errorResult).then(result=>{
      this.result=result;this.phase=result.ok?'saved':'failed';this.emit();
      if(result.ok) { try{saveStore.setItem('cd.nickname',name);}catch{/* private mode */} }
    });
    return true;
  }
  private emit() {this.listeners.forEach(listener=>listener());}
}
export function resultSave(run: ScoreRun | null, totals: Totals): SaveState {
  return new SaveState(name=>run?.submit(name,totals.score)
    ?? Promise.resolve({ok:false,message:'This run has no online checkpoint. Start a new run to save.',retry:false}));
}
