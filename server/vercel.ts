/**
 * Vercel entry for /api/scores. `npm run api` bundles this file and everything it
 * imports into api/scores.mjs, which is committed (never edit it by hand).
 *
 * The Upstash Redis integration (Vercel dashboard → Storage) sets the variables;
 * see env.ts for the names accepted.
 */
import { upstashEnv } from './env';
import { handleScores } from './scores';
import { upstashStore } from './upstashStore';

export default {
  async fetch(request: Request): Promise<Response> {
    const keys = upstashEnv(process.env);
    const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
    try {
      return await handleScores(request, {
        store: keys ? upstashStore(keys.url, keys.token) : null,
        ip,
        now: Date.now,
        newId: () => crypto.randomUUID(),
      });
    } catch (e) {
      console.error('[scores]', e);
      // The message is Upstash's status or error text (e.g. "Upstash 401"), never a key.
      const detail = e instanceof Error ? e.message.slice(0, 120) : 'unknown';
      return new Response(JSON.stringify({ error: 'UNAVAILABLE', reason: 'DATABASE_ERROR', detail }), {
        status: 503,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      });
    }
  },
};
