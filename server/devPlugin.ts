import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type { ScoreStore, handleScores as Handle } from './scores';

/**
 * Serves /api/scores from memory under `npm run dev` (and so in e2e), so the
 * leaderboard works locally without a database. Scores vanish on restart.
 * The handler is loaded through Vite, so vite.config.ts itself stays light.
 */
export function scoresDevApi(): Plugin {
  let store: ScoreStore | null = null;
  let n = 0;
  return {
    name: 'colintaire-scores-dev-api',
    configureServer(server) {
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (!req.url?.startsWith('/api/scores')) return next();
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', async () => {
          try {
            const { handleScores } = (await server.ssrLoadModule('/server/scores.ts')) as { handleScores: typeof Handle };
            const { memoryStore } = (await server.ssrLoadModule('/server/memoryStore.ts')) as typeof import('./memoryStore');
            store ??= memoryStore();
            const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);
            const request = new Request(`http://localhost${req.url}`, { method: req.method, body });
            const response = await handleScores(request, { store, ip: null, now: Date.now, newId: () => `dev-${++n}` });
            res.statusCode = response.status;
            response.headers.forEach((v, k) => res.setHeader(k, v));
            res.end(Buffer.from(await response.arrayBuffer()));
          } catch (e) {
            console.error('[scores dev api]', e);
            res.statusCode = 500;
            res.end();
          }
        });
      });
    },
  };
}
