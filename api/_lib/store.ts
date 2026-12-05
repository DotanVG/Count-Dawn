import { createClient, type Client, type Transaction, type InStatement } from '@libsql/client/web';
import { readFileSync } from 'node:fs';

export type Environment = 'prod' | 'preview';
export const environment = (value?: string): Environment => value === 'production' ? 'prod' : 'preview';
export interface Entry {
  env: Environment; nickname_norm: string; nickname_display: string;
  score: number; nights: number; kills: number; blood: number; flagged: number;
  game_version: string; week_key: string; updated_at: number;
}
export const MAX_NAMES = 10_000;
export function weekKey(now: number): string {
  const d = new Date(now); const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); d.setUTCHours(0,0,0,0);
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year,0,1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2,'0')}`;
}
const columns = 'env,nickname_norm,nickname_display,score,nights,kills,blood,flagged,game_version,week_key,updated_at';
export function createStore(db: Client) {
  let migration: Promise<void> | undefined;
  const migrate = (): Promise<void> => migration ??= db.executeMultiple(
    readFileSync(new URL('./migration.sql', import.meta.url), 'utf8'),
  ).catch(error => { migration = undefined; throw error; });
  function writes(entry: Entry): InStatement[] {
    const args = columns.split(',').map(key => entry[key as keyof Entry]);
    return ['scores','weekly_scores'].map(table => ({
      sql: `INSERT INTO ${table} (${columns}) VALUES (${args.map(()=>'?').join(',')})
        ON CONFLICT(${table === 'scores' ? 'env,nickname_norm' : 'env,week_key,nickname_norm'}) DO UPDATE SET
        nickname_display=excluded.nickname_display,score=excluded.score,nights=excluded.nights,
        kills=excluded.kills,blood=excluded.blood,flagged=excluded.flagged,
        game_version=excluded.game_version,week_key=excluded.week_key,updated_at=excluded.updated_at
        WHERE excluded.score > ${table}.score`, args,
    }));
  }
  async function submitScore(entry: Entry, transaction?: Transaction): Promise<void> {
    await migrate();
    const statements: InStatement[] = [...writes(entry),
      { sql: 'DELETE FROM weekly_scores WHERE week_key < ?', args: [weekKey(entry.updated_at - 7 * 86400000)] },
      { sql: 'DELETE FROM scores WHERE env=? AND nickname_norm IN (SELECT nickname_norm FROM scores WHERE env=? ORDER BY score DESC,nickname_norm LIMIT -1 OFFSET ?)', args: [entry.env,entry.env,MAX_NAMES] },
      { sql: 'DELETE FROM weekly_scores WHERE env=? AND week_key=? AND nickname_norm IN (SELECT nickname_norm FROM weekly_scores WHERE env=? AND week_key=? ORDER BY score DESC,nickname_norm LIMIT -1 OFFSET ?)', args: [entry.env,entry.week_key,entry.env,entry.week_key,MAX_NAMES] },
    ];
    if (transaction) { for (const statement of statements) await transaction.execute(statement); }
    else await db.batch(statements, 'write');
  }
  // Explicit public projection: review flags, version and internal keys never leave storage.
  async function top(env: Environment, week?: string) {
    await migrate();
    const result = await db.execute({ sql: `SELECT nickname_display AS nickname,score,nights,kills,blood FROM ${week ? 'weekly_scores' : 'scores'}
      WHERE env=? ${week ? 'AND week_key=?' : ''} ORDER BY score DESC,updated_at ASC,nickname_norm ASC LIMIT 50`,
      args: week ? [env,week] : [env] });
    return result.rows.map((row,index) => ({ rank:index+1, nickname:String(row.nickname), score:Number(row.score),
      nights:Number(row.nights), kills:Number(row.kills), blood:Number(row.blood) }));
  }
  return { migrate, submitScore, topAllTime: (env: Environment) => top(env),
    topWeekly: (env: Environment, week: string) => top(env,week) };
}
let client: Client | undefined;
export function database(): Client {
  if (client) return client;
  const url = process.env.TURSO_DATABASE_URL, authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || !authToken) throw Error('Leaderboard unavailable.');
  client = createClient({ url, authToken });
  return client;
}
