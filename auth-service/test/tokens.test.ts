import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config';
import { extractToken, hashToken, parseCookies, refreshCookie } from '../src/tokens';

test('extractToken reads a Bearer header', () => {
  assert.equal(extractToken('Bearer abc.def.ghi', undefined), 'abc.def.ghi');
  assert.equal(extractToken('bearer   xyz ', undefined), 'xyz');
});

test('extractToken falls back to ?token= from the original URI (WebSocket)', () => {
  assert.equal(extractToken(undefined, '/ws?token=tok123'), 'tok123');
  assert.equal(extractToken(undefined, '/ws?a=1&token=t2'), 't2');
});

test('extractToken returns null without credentials', () => {
  assert.equal(extractToken(undefined, undefined), null);
  assert.equal(extractToken('Basic abc', '/api/flow/beds'), null);
  assert.equal(extractToken(undefined, '/ws?token='), null);
});

test('parseCookies parses a cookie header', () => {
  assert.deepEqual(parseCookies('a=1; refresh=tok; b=c=d'), { a: '1', refresh: 'tok', b: 'c=d' });
  assert.deepEqual(parseCookies(undefined), {});
});

test('hashToken is a stable sha256 hex digest', () => {
  assert.equal(hashToken('x'), hashToken('x'));
  assert.notEqual(hashToken('x'), hashToken('y'));
  assert.match(hashToken('x'), /^[0-9a-f]{64}$/);
});

test('refreshCookie is HttpOnly, Secure, SameSite=Strict and scoped to /api/auth', () => {
  const c = refreshCookie('v', 60, 'example.test');
  for (const part of ['refresh=v', 'Path=/api/auth', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=60', 'Domain=example.test']) {
    assert.ok(c.includes(part), `missing ${part}`);
  }
  assert.ok(!refreshCookie('v', 60, '').includes('Domain='));
});

test('loadConfig rejects a short JWT secret and a missing database url', () => {
  assert.throws(() => loadConfig({ JWT_SECRET: 'short', DATABASE_URL: 'postgres://x' }), /JWT_SECRET/);
  assert.throws(() => loadConfig({ JWT_SECRET: 'x'.repeat(32), AUDIT_KEY: 'k'.repeat(16) }), /DATABASE_URL/);
});

test('loadConfig applies defaults', () => {
  const cfg = loadConfig({ JWT_SECRET: 'x'.repeat(32), DATABASE_URL: 'postgres://x', AUDIT_KEY: 'k'.repeat(16) });
  assert.equal(cfg.port, 3000);
  assert.equal(cfg.accessTtl, 600);
  assert.equal(cfg.refreshTtlDays, 7);
  assert.equal(cfg.seedDemo, false);
});
