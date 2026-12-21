import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedWhilePasswordPending } from '../src/app';
import { keyMatches, likePattern, parseAuditQuery, parseEntry } from '../src/audit';
import { loadConfig } from '../src/config';
import { parsePasswordChange } from '../src/users';

test('keyMatches accepts only the exact key', () => {
  assert.equal(keyMatches('secret-key-1234567', 'secret-key-1234567'), true);
  assert.equal(keyMatches('secret-key-1234568', 'secret-key-1234567'), false);
  assert.equal(keyMatches('short', 'secret-key-1234567'), false);
  assert.equal(keyMatches(undefined, 'secret-key-1234567'), false);
  assert.equal(keyMatches('anything', ''), false);
});

test('loadConfig requires a long enough AUDIT_KEY', () => {
  const base = { JWT_SECRET: 'x'.repeat(32), DATABASE_URL: 'postgres://x' };
  assert.throws(() => loadConfig({ ...base, AUDIT_KEY: 'short' }), /AUDIT_KEY/);
  assert.throws(() => loadConfig(base), /AUDIT_KEY/);
  assert.equal(loadConfig({ ...base, AUDIT_KEY: 'k'.repeat(16) }).auditKey, 'k'.repeat(16));
});

test('parseEntry accepts a well-formed event and trims oversized fields', () => {
  const e = parseEntry({ service: 'med', action: 'medication.prescribe', actorId: 'u1', actorRole: 'doctor', target: 'P-1', detail: { drug: 'x' } });
  assert.ok(e);
  assert.equal(e?.service, 'med');
  assert.deepEqual(e?.detail, { drug: 'x' });
  assert.equal(parseEntry({ service: 'med', action: 'a', target: 't'.repeat(500) })?.target.length, 200);
});

test('parseEntry rejects malformed services and actions', () => {
  assert.equal(parseEntry(undefined), null);
  assert.equal(parseEntry({ service: 'Med!', action: 'ok' }), null);
  assert.equal(parseEntry({ service: 'med', action: '' }), null);
  assert.equal(parseEntry({ service: 'med', action: "x'; DROP TABLE users;--" }), null);
});

test('parseEntry replaces oversized or non-object detail', () => {
  assert.deepEqual(parseEntry({ service: 'a', action: 'b', detail: { big: 'x'.repeat(3000) } })?.detail, { truncated: true });
  assert.deepEqual(parseEntry({ service: 'a', action: 'b', detail: ['x'] })?.detail, {});
});

test('parseAuditQuery clamps paging and drops unsafe filters', () => {
  assert.deepEqual(parseAuditQuery({}), { limit: 50, offset: 0, service: '', action: '', q: '' });
  assert.equal(parseAuditQuery({ limit: '9999' }).limit, 200);
  assert.equal(parseAuditQuery({ limit: '-5' }).limit, 1);
  assert.equal(parseAuditQuery({ offset: '-1' }).offset, 0);
  assert.equal(parseAuditQuery({ limit: 'abc' }).limit, 50);
  assert.equal(parseAuditQuery({ service: "auth'--" }).service, '');
  assert.equal(parseAuditQuery({ service: 'auth', action: 'login.failed' }).action, 'login.failed');
});

test('likePattern escapes LIKE wildcards', () => {
  assert.equal(likePattern('50%_a\\b'), '%50\\%\\_a\\\\b%');
});

test('parsePasswordChange validates length and that the password changes', () => {
  assert.equal(parsePasswordChange({}).ok, false);
  assert.equal(parsePasswordChange({ current: 'old-password-1', next: 'short' }).ok, false);
  assert.equal(parsePasswordChange({ current: 'same-password-1', next: 'same-password-1' }).ok, false);
  assert.equal(parsePasswordChange({ current: 'old-password-1', next: 'brand-new-pass-2' }).ok, true);
});

test('a pending password change confines the token to the change-password and /me calls', () => {
  assert.equal(allowedWhilePasswordPending('/api/auth/password'), true);
  assert.equal(allowedWhilePasswordPending('/api/auth/me'), true);
  assert.equal(allowedWhilePasswordPending('/api/auth/password?x=1'), true);
  assert.equal(allowedWhilePasswordPending('/api/flow/beds'), false);
  assert.equal(allowedWhilePasswordPending('/api/auth/users'), false);
  assert.equal(allowedWhilePasswordPending('/ws?token=abc'), false);
  assert.equal(allowedWhilePasswordPending(undefined), false);
});
