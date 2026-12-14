import { describe, expect, it } from 'vitest';
import { upstashEnv } from '../../server/env';

describe('finding the Upstash keys', () => {
  it('reads the standard names', () => {
    expect(upstashEnv({ KV_REST_API_URL: 'u', KV_REST_API_TOKEN: 't', KV_REST_API_READ_ONLY_TOKEN: 'ro' })).toEqual({ url: 'u', token: 't' });
    expect(upstashEnv({ UPSTASH_REDIS_REST_URL: 'u', UPSTASH_REDIS_REST_TOKEN: 't' })).toEqual({ url: 'u', token: 't' });
  });
  it('accepts a custom prefix and never uses the read-only token', () => {
    expect(upstashEnv({ STORAGE_KV_REST_API_URL: 'u', STORAGE_KV_REST_API_READ_ONLY_TOKEN: 'ro', STORAGE_KV_REST_API_TOKEN: 't' })).toEqual({ url: 'u', token: 't' });
  });
  it('pairs the URL with the token of the same prefix', () => {
    expect(upstashEnv({ A_KV_REST_API_URL: 'a', A_KV_REST_API_TOKEN: 'ta', BB_KV_REST_API_TOKEN: 'tb' })).toEqual({ url: 'a', token: 'ta' });
  });
  it('is null when a key is missing', () => {
    expect(upstashEnv({})).toBeNull();
    expect(upstashEnv({ KV_REST_API_URL: 'u', KV_REST_API_READ_ONLY_TOKEN: 'ro' })).toBeNull();
  });
});
