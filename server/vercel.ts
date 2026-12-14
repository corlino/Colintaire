/**
 * Vercel entry for /api/scores. `npm run api` bundles this file and everything it
 * imports into api/scores.mjs, which is committed (never edit it by hand).
 *
 * The Upstash Redis integration (Vercel dashboard → Storage) sets the variables.
 * Both naming schemes it has used are accepted.
 */
import { handleScores } from './scores';
import { upstashStore } from './upstashStore';

const env = (...names: string[]) => names.map((n) => process.env[n]).find((v) => v);

export default {
  async fetch(request: Request): Promise<Response> {
    const url = env('UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL');
    const token = env('UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_TOKEN');
    const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
    try {
      return await handleScores(request, {
        store: url && token ? upstashStore(url, token) : null,
        ip,
        now: Date.now,
        newId: () => crypto.randomUUID(),
      });
    } catch (e) {
      console.error('[scores]', e);
      return new Response(JSON.stringify({ error: 'UNAVAILABLE' }), { status: 503, headers: { 'content-type': 'application/json' } });
    }
  },
};
