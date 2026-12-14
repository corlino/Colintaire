import type { ScoreStore } from './scores';

/** In-memory ScoreStore for `npm run dev`, e2e and tests. Expiry is ignored: it lasts as long as the process. */
export function memoryStore(): ScoreStore {
  const keys = new Set<string>();
  const counts = new Map<string, number>();
  const boards = new Map<string, { value: number; member: string }[]>();
  return {
    async claim(key) {
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    },
    async hit(key) {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return n;
    },
    async add(board, value, member, keep) {
      // Same order as a Redis sorted set: by value, then by member.
      const list = [...(boards.get(board) ?? []), { value, member }]
        .sort((a, b) => a.value - b.value || (a.member < b.member ? -1 : a.member > b.member ? 1 : 0))
        .slice(0, keep);
      boards.set(board, list);
      const i = list.findIndex((e) => e.member === member);
      return i < 0 ? null : i;
    },
    async top(board, n) {
      return (boards.get(board) ?? []).slice(0, n).map((e) => e.member);
    },
  };
}
