import type { IncomingMessage, ServerResponse } from 'node:http';
import { database, environment } from './store.js';
import { createService } from './integrity.js';

let service: ReturnType<typeof createService> | undefined;
export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  try {
    service ??= createService(database(), environment(process.env.VERCEL_ENV));
    const host = req.headers.host ?? 'localhost';
    const headers = new Headers();
    for (const name of ['origin','cookie','content-type']) {
      const value = req.headers[name]; if (typeof value === 'string') headers.set(name,value);
    }
    const request = new Request(`https://${host}${req.url}`, {method:req.method,headers,
      ...(req.method === 'POST' ? {body: typeof req.body === 'string' ? req.body : JSON.stringify(req.body)} : {})});
    // Vercel overwrites x-forwarded-for with the connecting client IP.
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? 'unknown').split(',')[0].trim();
    const response = await service.handle(request,ip);
    response.headers.forEach((value,name) => res.setHeader(name,value));
    res.statusCode=response.status; res.end(await response.text());
  } catch {
    res.statusCode=503;res.setHeader('content-type','application/json');
    res.end(JSON.stringify({error:'Leaderboard is unavailable. Please try again.'}));
  }
}
