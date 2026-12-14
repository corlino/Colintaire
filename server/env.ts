/**
 * Finds the Upstash REST URL and token in the environment. Vercel's Upstash
 * integration names them KV_REST_API_URL / KV_REST_API_TOKEN (older:
 * UPSTASH_REDIS_REST_URL / _TOKEN), and may add a custom prefix such as
 * STORAGE_KV_REST_API_URL, so any prefix is accepted. The read-only token is never used.
 */
const URL_SUFFIXES = ['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL'];
const TOKEN_SUFFIXES = ['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN'];

function find(env: Record<string, string | undefined>, suffixes: string[]): { name: string; value: string } | null {
  for (const suffix of suffixes) {
    // An exact name wins over a prefixed one.
    const names = Object.keys(env)
      .filter((n) => n.endsWith(suffix) && env[n])
      .sort((a, b) => a.length - b.length);
    if (names[0]) return { name: names[0], value: env[names[0]] as string };
  }
  return null;
}

export function upstashEnv(env: Record<string, string | undefined>): { url: string; token: string } | null {
  const url = find(env, URL_SUFFIXES);
  if (!url) return null;
  // Prefer the token with the same prefix as the URL.
  const prefix = url.name.slice(0, url.name.length - (URL_SUFFIXES.find((s) => url.name.endsWith(s)) ?? '').length);
  const sameFamily = url.name.endsWith('KV_REST_API_URL') ? 'KV_REST_API_TOKEN' : 'UPSTASH_REDIS_REST_TOKEN';
  const token = env[prefix + sameFamily] ? { value: env[prefix + sameFamily] as string } : find(env, TOKEN_SUFFIXES);
  return token ? { url: url.value, token: token.value } : null;
}
