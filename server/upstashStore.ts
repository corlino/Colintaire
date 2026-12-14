import type { ScoreStore } from './scores';

type Command = (string | number)[];

/**
 * ScoreStore on Upstash Redis over its REST API (no client library: one fetch per call).
 * Each call is one pipeline request; see https://upstash.com/docs/redis/features/restapi.
 */
export function upstashStore(url: string, token: string, fetchFn: typeof fetch = fetch): ScoreStore {
  async function pipeline(commands: Command[]): Promise<unknown[]> {
    const res = await fetchFn(`${url.replace(/\/$/, '')}/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`Upstash ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    const failed = out.find((r) => r.error);
    if (failed) throw new Error(`Upstash: ${failed.error}`);
    return out.map((r) => r.result);
  }
  return {
    async claim(key, ttl) {
      const [r] = await pipeline([['SET', key, '1', 'NX', 'EX', ttl]]);
      return r === 'OK';
    },
    async hit(key, windowSeconds) {
      const [n] = await pipeline([
        ['INCR', key],
        ['EXPIRE', key, windowSeconds, 'NX'],
      ]);
      return Number(n);
    },
    async add(board, value, member, keep) {
      const [, , place] = await pipeline([
        ['ZADD', board, value, member],
        ['ZREMRANGEBYRANK', board, keep, -1],
        ['ZRANK', board, member],
      ]);
      return place === null || place === undefined ? null : Number(place);
    },
    async top(board, n) {
      const [members] = await pipeline([['ZRANGE', board, 0, n - 1]]);
      return Array.isArray(members) ? members.map(String) : [];
    },
  };
}
