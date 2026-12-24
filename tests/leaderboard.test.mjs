import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { createService } from '../api/_lib/integrity.ts';
import { createStore, weekKey, environment, MAX_NAMES } from '../api/_lib/store.ts';
import { evaluateNight, nightBounds, GAME_VERSION } from '../src/leaderboard/rules.ts';
import { nicknameError, normalizeName } from '../src/leaderboard/nickname.ts';
import { SaveState, transientStatus, errorResult, ApiError, ScoreRun, post } from '../src/leaderboard/client.ts';
import { consentRegion } from '../src/leaderboard/layout.ts';
import { readFileSync } from 'node:fs';

function log(n=1,{regular,throwers=0,blood,outcome='coffin',bosses=true,events=true}={}) {
  const b=nightBounds(n);regular??=b.minReg;
  const hunters={spike:regular-throwers,pitchfork:0,torch:0,thrower:throwers};
  const entries=[];let id=0;
  // Sequential spawn/kill pairs prove turnover without exceeding the live cap.
  for(const kind of ['spike','thrower'])for(let k=0;k<hunters[kind];k++){
    entries.push({id:++id,kind,event:'spawn'},{id,kind,event:'kill'});
  }
  return {night:n,outcome,hunters,captains:bosses?b.lineup.captains:0,priests:bosses?b.lineup.priests:0,
    spawnedCaptains:bosses?b.lineup.captains:0,spawnedPriests:bosses?b.lineup.priests:0,
    blood:blood??b.target,...(events?{events:entries}:{})};
}
const golden=JSON.parse(readFileSync(new URL('./fixtures/leaderboard-golden.json',import.meta.url),'utf8'));
function fixture(mode) {
  // Frozen document data, deliberately independent of production bounds/constants.
  return golden[mode].rows.map(([melee,thrower,captains,priests,blood],i)=>{
    const events=[];let id=0;
    for(const [kind,count] of [['spike',melee],['thrower',thrower]])for(let j=0;j<count;j++)
      events.push({id:++id,kind,event:'spawn'},{id,kind,event:'kill'});
    return {night:i+1,outcome:'coffin',hunters:{spike:melee,pitchfork:0,torch:0,thrower},
      captains,priests,spawnedCaptains:captains,spawnedPriests:priests,blood,events};
  });
}
for(const [name,expected] of [['strong',44190],['weak',41865],['max',57770],['average',14570]]){
  test(`formula v1.1 golden event fixture ${name}: ${expected}`,()=>{
    assert.equal(golden[name].score,expected);
    assert.equal(fixture(name).reduce((sum,night)=>sum+evaluateNight(night).score,0),expected);
  });
}
test('no spawn log means throwers earn 20, with log 30',()=>{
  const entry=log(2,{throwers:2});assert.equal(evaluateNight(entry).score-evaluateNight({...entry,events:undefined}).score,20);
});
test('reject impossible N1 200 kills, N1 thrower, blood beyond claimed kills, and false boss',()=>{
  for(const entry of [log(1,{regular:200}),log(1,{throwers:1}),log(1,{blood:76}),
    {...log(),spawnedCaptains:0},log(1,{regular:1,bosses:true,blood:0,outcome:'death'})])assert.throws(()=>evaluateNight(entry));
});
test('live thrower cap, missing/duplicate spawn, forged kill count rejected',()=>{
  const entry=log(2,{throwers:2});
  const pair=entry.events.filter(e=>e.kind==='thrower');
  assert.throws(()=>evaluateNight({...entry,events:[...entry.events.filter(e=>e.kind!=='thrower'),pair[0],pair[2],pair[1],pair[3]]}),/thrower/);
  assert.throws(()=>evaluateNight({...entry,events:entry.events.slice(1)}),/matching/);
  assert.throws(()=>evaluateNight({...entry,hunters:{...entry.hunters,thrower:3}}),/mismatch/);
});
test('a boss requires actually collected quota even on an unfinished night',()=>{
  assert.throws(()=>evaluateNight(log(1,{regular:10,blood:0,outcome:'death'})),/quota was collected/);
  assert.throws(()=>evaluateNight({...log(1,{regular:10,blood:49,outcome:'death'}),captains:0}),/quota was collected/);
  assert.doesNotThrow(()=>evaluateNight({...log(1,{regular:10,blood:50,outcome:'death'}),captains:0}));
});
test('stall to dawn at maxReg and maxReg+1 accepted, maxReg+2 review-flagged',()=>{
  const b=nightBounds(1);
  for(const extra of [0,1,2]){
    const result=evaluateNight(log(1,{regular:b.maxReg+extra,blood:(b.maxReg+extra)*b.maxDrop,bosses:false,outcome:'dawn'}));
    assert.equal(result.exceeded,extra===2);
  }
});

async function harness(t,env='preview',db=createClient({url:'file::memory:'})) {
  t.after(()=>db.close());let at=Date.UTC(2026,11,5);let cookie='';
  const service=createService(db,env,()=>at);
  const call=async(action,body,opts={})=>{
    const result=await service.handle(new Request(`https://game.test/api/run/${action}`,{method:'POST',
      headers:{cookie:opts.cookie??cookie,'content-type':'application/json',...(opts.headers??{})},body:JSON.stringify(body)}),opts.ip??'local');
    if(result.headers.get('set-cookie'))cookie=result.headers.get('set-cookie').split(';')[0];
    return {status:result.status,body:await result.json(),headers:result.headers};
  };
  const start=async()=>{const result=await call('start',{version:GAME_VERSION});assert.equal(result.status,200);return result.body.token;};
  const checkpoint=(token,entry)=>call('checkpoint',{token,event:'end',log:entry});
  const submit=(token,score=850,nickname='Dracula')=>call('submit',{token,score,nickname});
  return {db,service,call,start,checkpoint,submit,advance:ms=>{at+=ms;},get time(){return at;},get cookie(){return cookie;}};
}
for(const name of ['strong','weak','max','average'])test(`golden ${name} checkpoints recompute and save through real libsql`,async t=>{
  const h=await harness(t),token=await h.start();
  const nights=[...fixture(name),{night:golden[name].rows.length+1,outcome:'death',
    hunters:{spike:0,pitchfork:0,torch:0,thrower:0},captains:0,priests:0,
    spawnedCaptains:0,spawnedPriests:0,blood:0,events:[]}];
  for(const night of nights){
    if(night.night>1)assert.equal((await h.call('checkpoint',{token,event:'start',night:night.night})).status,200);
    h.advance(59000);
    const result=await h.checkpoint(token,night);assert.equal(result.status,200,JSON.stringify(result.body));
  }
  assert.equal((await h.submit(token,golden[name].score,`Golden ${name}`)).status,200);
  const board=await h.service.handle(new Request('https://game.test/api/leaderboard?range=all'));
  const data=await board.json();assert.equal(data.entries[0].score,golden[name].score);
  assert.equal(data.entries[0].nights,golden[name].rows.length);
  assert.deepEqual(Object.keys(data.entries[0]).sort(),['blood','kills','nickname','nights','rank','score']);
});
test('single-use session-bound token, exact recomputation and hidden review data',async t=>{
  const h=await harness(t),token=await h.start();h.advance(59000);
  assert.equal((await h.checkpoint(token,log(1,{outcome:'death'}))).status,200);
  assert.equal((await h.call('submit',{token,score:650,nickname:'Dracula'},{cookie:'cd_session='+'b'.repeat(64)})).status,401);
  assert.equal((await h.submit(token,9999)).status,400);
  assert.equal((await h.submit(token,650)).status,200);
  assert.equal((await h.submit(token,650)).status,200);
  assert.equal((await h.call('submit',{token,score:650,nickname:'Dracula'},{cookie:'cd_session='+'b'.repeat(64)})).status,401);
  const rows=await h.service.store.topAllTime('preview');assert.equal(rows[0].score,650);
  assert.deepEqual(Object.keys(rows[0]).sort(),['blood','kills','nickname','nights','rank','score']);
});
test('cookie-less embedded run remains session-bound from start through submit',async t=>{
  const h=await harness(t),session='c'.repeat(64),other='d'.repeat(64);
  const result=await h.call('start',{version:GAME_VERSION,session},{cookie:''});
  assert.equal(result.status,200);const token=result.body.token;h.advance(59000);
  assert.equal((await h.call('checkpoint',{token,session:other,event:'end',log:log(1,{outcome:'death'})},{cookie:''})).status,401);
  assert.equal((await h.call('checkpoint',{token,session,event:'end',log:log(1,{outcome:'death'})},{cookie:''})).status,200);
  assert.equal((await h.call('submit',{token,session:other,score:650,nickname:'Count'},{cookie:''})).status,401);
  assert.equal((await h.call('submit',{token,session,score:650,nickname:'Count'},{cookie:''})).status,200);
  assert.equal((await h.call('start',{version:GAME_VERSION,session:'invalid'},{cookie:''})).status,400);
});
test('impossible summaries are rejected through the API without consuming the run',async t=>{
  const h=await harness(t),token=await h.start();h.advance(59000);
  for(const night of [log(1,{regular:200}),log(1,{throwers:1}),log(1,{blood:76}),log(1,{blood:0,outcome:'death'})]){
    const result=await h.checkpoint(token,night);assert.equal(result.status,400);
    assert.ok(result.body.error);
  }
  assert.equal((await h.checkpoint(token,log(1,{outcome:'death'}))).status,200);
  assert.equal((await h.submit(token,650)).status,200);
});
test('server gap under 8s rejected, huge paused gap accepted, checkpoint ACK retry idempotent',async t=>{
  const h=await harness(t),token=await h.start();h.advance(7999);
  assert.equal((await h.checkpoint(token,log())).status,400);h.advance(1);
  assert.equal((await h.checkpoint(token,log())).status,200);
  assert.equal((await h.checkpoint(token,log())).status,200);
  assert.equal((await h.call('checkpoint',{token,event:'start',night:2})).status,200);
  h.advance(7999);assert.equal((await h.checkpoint(token,log(2,{outcome:'death'}))).status,400);
  h.advance(600001);assert.equal((await h.checkpoint(token,log(2,{outcome:'death'}))).status,200);
  assert.equal((await h.submit(token,850+745)).status,200);
});
test('2x speed saved and flagged; no maximum gap; normal stall unflagged',async t=>{
  for(const [gap,flag] of [[30000,1],[59000,0],[600000,0]]){
    const h=await harness(t),token=await h.start();h.advance(gap);
    const entry=log(1,{regular:48,blood:240,bosses:false,outcome:'dawn'});
    assert.equal((await h.checkpoint(token,entry)).status,200);
    assert.equal((await h.submit(token,evaluateNight(entry).score)).status,200);
    const stored=await h.db.execute('SELECT flagged FROM scores');assert.equal(Number(stored.rows[0].flagged),flag);
    assert.equal((await h.call('checkpoint',{token,event:'start',night:2})).status,409);
  }
});
test('three nights near envelope saved with flag and visible immediately',async t=>{
  const h=await harness(t),token=await h.start();let total=0;
  for(let n=1;n<=3;n++){
    if(n>1)await h.call('checkpoint',{token,event:'start',night:n});
    h.advance(59000);const b=nightBounds(n),entry=log(n,{regular:b.maxReg,throwers:n===1?0:b.maxReg,blood:b.maxBlood,outcome:n===3?'death':'coffin'});
    total+=evaluateNight(entry).score;assert.equal((await h.checkpoint(token,entry)).status,200);
  }
  assert.equal((await h.submit(token,total)).status,200);
  assert.equal(Number((await h.db.execute('SELECT flagged FROM scores')).rows[0].flagged),1);
  assert.equal((await h.service.store.topAllTime('preview')).length,1);
});
test('unfinished-night envelope excludes bosses and floods that never happened',async t=>{
  const h=await harness(t),token=await h.start();let score=0;
  for(let n=1;n<=6;n++){
    if(n>1)assert.equal((await h.call('checkpoint',{token,event:'start',night:n})).status,200);
    h.advance(59000);const b=nightBounds(n);
    const night=n<=2?log(n,{regular:b.maxReg,throwers:n===1?0:b.maxReg,blood:b.maxBlood}):
      n===6?log(n,{regular:b.maxReg,throwers:b.maxReg,blood:b.maxReg*b.maxDrop,bosses:false,outcome:'dawn'}):log(n);
    score+=evaluateNight(night).score;assert.equal((await h.checkpoint(token,night)).status,200);
  }
  assert.equal((await h.submit(token,score)).status,200);
  assert.equal(Number((await h.db.execute('SELECT flagged FROM scores')).rows[0].flagged),1);
});
test('terminal required, expiry, foreign origin and rate limit enforced',async t=>{
  const h=await harness(t),token=await h.start();
  assert.equal((await h.submit(token,0)).status,400);
  assert.equal((await h.call('start',{version:GAME_VERSION},{headers:{origin:'https://other.test'}})).status,403);
  for(let i=0;i<4;i++)await h.submit(token,0);
  assert.equal((await h.submit(token,0)).status,429);
  h.advance(86400001);assert.equal((await h.submit(token,0)).status,401);
  assert.equal(Number((await h.db.execute('SELECT count(*) AS n FROM runs')).rows[0].n),0);
});
test('GET /api/leaderboard is allowed under 60/min per IP and returns 429 over the cap',async t=>{
  const h=await harness(t);
  const board=ip=>h.service.handle(new Request('https://game.test/api/leaderboard?range=all'),ip);
  for(let i=0;i<60;i++)assert.equal((await board('local')).status,200);
  const over=await board('local');
  assert.equal(over.status,429);
  assert.equal(over.headers.get('retry-after'),'60');
  assert.equal((await board('other')).status,200);
  h.advance(60000);
  assert.equal((await board('local')).status,200);
});
test('parallel and lost-ACK submits retain one write; failed score write rolls token back',async t=>{
  const h=await harness(t),token=await h.start();h.advance(59000);
  await h.checkpoint(token,log(1,{outcome:'death'}));
  await h.db.execute("CREATE TRIGGER fail_score BEFORE INSERT ON scores BEGIN SELECT RAISE(ABORT,'local fault'); END");
  assert.equal((await h.submit(token,650)).status,503);
  await h.db.execute('DROP TRIGGER fail_score');
  const results=await Promise.all([h.submit(token,650),h.submit(token,650)]);
  assert.ok(results.some(r=>r.status===200));
  assert.ok(results.every(r=>[200,503].includes(r.status)));
  await h.db.execute("CREATE TRIGGER forbid_replay BEFORE INSERT ON scores BEGIN SELECT RAISE(ABORT,'no replay writes'); END");
  assert.equal((await h.submit(token,650)).status,200);
  assert.equal((await h.submit(token,650,'Another Count')).status,409);
  assert.equal((await h.service.store.topAllTime('preview')).length,1);
});

function entry(name='Count',score=100,env='preview',at=Date.UTC(2026,11,5)) {
  return {env,nickname_norm:normalizeName(name),nickname_display:name.trim(),score,nights:1,kills:2,blood:3,
    flagged:1,game_version:GAME_VERSION,week_key:weekKey(at),updated_at:at};
}
test('real libsql migration twice, upsert only higher, HE normalization dedup, env and weekly separation',async t=>{
  const db=createClient({url:'file::memory:'});t.after(()=>db.close());const store=createStore(db);
  await Promise.all([store.migrate(),store.migrate()]);await createStore(db).migrate();
  for(const [name,value] of [['Count',100],[' count ',50],['COUNT',100],['cOuNt',200]])await store.submitScore(entry(name,value));
  assert.equal((await store.topAllTime('preview'))[0].score,200);
  assert.equal((await store.topAllTime('preview'))[0].nickname,'cOuNt');
  await store.submitScore(entry('שָׁלוֹם',300));await store.submitScore(entry('שלום',400));
  assert.equal((await store.topAllTime('preview')).length,2);
  await store.submitScore(entry('Count',900,'prod'));
  assert.equal((await store.topAllTime('prod'))[0].score,900);
  const next=Date.UTC(2026,11,12);await store.submitScore(entry('COUNT',20,'preview',next));
  assert.equal((await store.topWeekly('preview',weekKey(next)))[0].score,20);
  assert.equal((await store.topAllTime('preview')).find(e=>e.nickname==='cOuNt').score,200);
  assert.equal(Number((await db.execute('SELECT count(*) AS n FROM scores')).rows[0].n),3);
  assert.equal(environment('production'),'prod');for(const value of ['preview','development',undefined,'prod'])assert.equal(environment(value),'preview');
  assert.equal(weekKey(Date.UTC(2027,0,1)),'2026-W53');
  for(const table of ['scores','weekly_scores']){
    const sql=String((await db.execute(`SELECT sql FROM sqlite_master WHERE name='${table}'`)).rows[0].sql);
    assert.match(sql,/CHECK\(env IN \('prod','preview'\)\)/);
  }
});
test('storage top 50, fixed nickname row growth, bounded ranking retention and two weekly partitions',async t=>{
  const db=createClient({url:'file::memory:'});t.after(()=>db.close());const store=createStore(db);await store.migrate();
  await db.execute(`WITH RECURSIVE names(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM names WHERE n<${MAX_NAMES+5})
    INSERT INTO scores SELECT 'preview','name'||n,'Name'||n,n,1,1,1,0,'test','2026-W49',1 FROM names`);
  await store.submitScore(entry('Winner',999999));
  assert.equal(Number((await db.execute('SELECT count(*) AS n FROM scores')).rows[0].n),MAX_NAMES);
  assert.equal((await store.topAllTime('preview')).length,50);
  for(let i=0;i<20;i++)await store.submitScore(entry('Winner',i));
  assert.equal(Number((await db.execute("SELECT count(*) AS n FROM scores WHERE nickname_norm='winner'")).rows[0].n),1);
  await store.submitScore(entry('Next',20,'preview',Date.UTC(2027,0,5)));
  assert.equal((await store.topWeekly('preview','2026-W49')).length,0);
});
test('weekly retention is bounded per environment and higher-only writes preserve all metadata',async t=>{
  const db=createClient({url:'file::memory:'});t.after(()=>db.close());const store=createStore(db);await store.migrate();
  const best=entry('Keeper',500);await store.submitScore(best);
  await store.submitScore({...entry('KEEPER',500),flagged:0,kills:999,blood:999});
  await store.submitScore({...entry(' keeper ',100),flagged:0,kills:999,blood:999});
  const row=(await db.execute("SELECT * FROM scores WHERE nickname_norm='keeper'")).rows[0];
  for(const field of ['nickname_display','score','kills','blood','flagged'])assert.equal(row[field],best[field]);
  await store.submitScore(entry('ProdKeeper',700,'prod'));
  const week=weekKey(best.updated_at);
  await db.execute({sql:`WITH RECURSIVE names(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM names WHERE n<${MAX_NAMES+5})
    INSERT INTO weekly_scores SELECT 'preview','name'||n,'Name'||n,n,1,1,1,0,'test',?,1 FROM names`,args:[week]});
  await store.submitScore(entry('WeeklyWinner',999999));
  const count=await db.execute({sql:'SELECT count(*) AS n FROM weekly_scores WHERE env=? AND week_key=?',args:['preview',week]});
  assert.equal(Number(count.rows[0].n),MAX_NAMES);
  assert.equal((await store.topWeekly('prod',week))[0].nickname,'ProdKeeper');
});
test('run and rate storage refuse capacity and reclaim expired rows',async t=>{
  const h=await harness(t);await h.service.store.migrate();
  await h.db.execute({sql:`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<10000)
    INSERT INTO runs SELECT 'preview','old'||i,'session',?,'{}' FROM n`,args:[h.time+1000]});
  assert.equal((await h.call('start',{version:GAME_VERSION})).status,429);
  assert.equal(Number((await h.db.execute('SELECT count(*) AS n FROM runs')).rows[0].n),10000);
  h.advance(1001);assert.equal((await h.call('start',{version:GAME_VERSION})).status,200);
  assert.equal(Number((await h.db.execute('SELECT count(*) AS n FROM runs')).rows[0].n),1);
  await h.db.execute('DELETE FROM rate_limits');
  await h.db.execute({sql:`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<20000)
    INSERT INTO rate_limits SELECT 'preview','old'||i,1,? FROM n`,args:[h.time+60000]});
  assert.equal((await h.call('start',{version:GAME_VERSION})).status,429);
  assert.equal(Number((await h.db.execute('SELECT count(*) AS n FROM rate_limits')).rows[0].n),20000);
  h.advance(60001);assert.equal((await h.call('start',{version:GAME_VERSION})).status,200);
  assert.equal(Number((await h.db.execute('SELECT count(*) AS n FROM rate_limits')).rows[0].n),2);
});
test('nickname filter HE+EN, niqqud, separators, controls and markup',()=>{
  for(const name of ['Count','דּוֹתָן',' Night  Hunter ','Alpha_99'])assert.equal(nicknameError(name),null);
  for(const name of ['ab','a!b','<img src=x>','f_u-c k','נאצי','ז ו נ ה','A\u202eB','shithead'])assert.ok(nicknameError(name),name);
  assert.equal(normalizeName('  COUNT   DAWN '),'count dawn');assert.equal(normalizeName('שָׁלוֹם'),'שלום');
});
test('save phase optimistic and isolated, reason retained, no Retry on 401 or nickname rejection',async()=>{
  let resolve;const save=new SaveState(()=>new Promise(r=>{resolve=r;}));
  assert.equal(save.start('ab'),false);assert.equal(save.phase,'ready');
  assert.equal(save.start('Count'),true);assert.equal(save.phase,'saving');assert.equal(save.start('Count'),false);
  resolve(errorResult(new ApiError(401,'Run token expired.')));await new Promise(r=>setImmediate(r));
  assert.equal(save.phase,'failed');assert.equal(save.result.retry,false);assert.equal(save.result.message,'Run token expired.');
  assert.equal(save.start('Count'),false);
  assert.equal(transientStatus(400),false);assert.equal(transientStatus(401),false);assert.equal(transientStatus(429),true);assert.equal(transientStatus(503),true);
  const retry=new SaveState(async()=>({ok:false,message:'Offline',retry:true}));retry.start('Count');await new Promise(r=>setImmediate(r));
  assert.equal(retry.start('Count'),true);
});
test('consent-safe regions and Phaser post-fit resize source',()=>{
  assert.deepEqual(consentRegion(568,320,{left:8,right:300,top:130,bottom:312}),{left:312,top:12,right:556,bottom:308});
  const portrait=consentRegion(390,844,{left:12,right:378,top:690,bottom:832});assert.equal(portrait.bottom,678);
  const source=readFileSync(new URL('../src/leaderboard/panel.ts',import.meta.url),'utf8');
  assert.match(source,/scene\.scale\.on\('resize',\s*afterFit\)/);assert.doesNotMatch(source,/window\.addEventListener\('resize'/);
});
test('run client gets token only at construction; old queues keep their own run data',async t=>{
  const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});const requests=[];
  globalThis.fetch=async(url,opts)=>{const body=JSON.parse(opts.body);requests.push({url,body});return new Response(JSON.stringify(url.endsWith('/start')?{token:'test-token'}:{ok:true}));};
  const first=new ScoreRun();first.startNight(1);const actor={};first.spawn(actor,'spike');first.kill(actor,'spike');first.collect(3);first.endNight('death');
  const second=new ScoreRun();second.startNight(1);
  await first.submit('Count',35);
  assert.equal(requests.filter(r=>r.url.endsWith('/start')).length,2);
  assert.equal(requests.find(r=>r.url.endsWith('/checkpoint')).body.log.blood,3);
  assert.equal(requests.find(r=>r.url.endsWith('/submit')).body.score,35);
  const firstSession=requests.find(r=>r.url.endsWith('/submit')).body.session;
  assert.match(firstSession,/^[a-f0-9]{64}$/);
  assert.equal(requests.find(r=>r.url.endsWith('/checkpoint')).body.session,firstSession);
  assert.notEqual(requests.filter(r=>r.url.endsWith('/start'))[1].body.session,firstSession);
});
test('HTTP 200 is not an acknowledgement without valid protocol JSON',async t=>{
  const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
  for(const body of ['', '<html>fallback</html>', '{}', 'null', '{"ok":false}', '[]']){
    globalThis.fetch=async()=>new Response(body,{status:200});
    for(const path of ['checkpoint','submit'])await assert.rejects(post(path,{}),/did not acknowledge/);
  }
  globalThis.fetch=async()=>new Response('{"ok":true}',{status:200});
  assert.deepEqual(await post('submit',{}),{ok:true});
  globalThis.fetch=async()=>new Response('null',{status:401});
  await assert.rejects(post('submit',{}),error=>error instanceof ApiError && !errorResult(error).retry);
});
test('malformed success cannot mark SaveState saved; transient failure can retry',async t=>{
  const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let responseBody='{}';
  globalThis.fetch=async url=>new Response(url.endsWith('/start')?JSON.stringify({token:'test-token'}):responseBody);
  const run=new ScoreRun(),save=new SaveState(name=>run.submit(name,0));
  save.start('Count');await new Promise(r=>setImmediate(r));
  assert.equal(save.phase,'failed');assert.equal(save.result.retry,true);
  responseBody='{"ok":true}';save.start('Count');await new Promise(r=>setImmediate(r));
  assert.equal(save.phase,'saved');
});
