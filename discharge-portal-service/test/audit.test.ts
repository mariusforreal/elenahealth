import assert from 'node:assert/strict';
import test from 'node:test';
import { audit, buildEvent } from '../src/audit';

const req = (headers: Record<string, string>) => ({ header: (n: string) => headers[n.toLowerCase()] });

test('buildEvent takes the actor from the gateway identity headers', () => {
  const e = buildEvent(req({ 'x-user-id': 'u1', 'x-user-role': 'doctor' }), 'discharge.issue', 'P-1', { a: 1 });
  assert.deepEqual(e, {
    service: 'discharge',
    action: 'discharge.issue',
    target: 'P-1',
    actorId: 'u1',
    actorRole: 'doctor',
    detail: { a: 1 },
  });
});

test('buildEvent tolerates missing identity headers', () => {
  const e = buildEvent(req({}), 'record.view', 'P-2');
  assert.equal(e.actorId, '');
  assert.equal(e.actorRole, '');
  assert.deepEqual(e.detail, {});
});

test('audit does nothing when the audit endpoint is not configured', () => {
  assert.doesNotThrow(() => audit(req({}), 'x', 'y', {}, {}));
  assert.doesNotThrow(() => audit(req({}), 'x', 'y', {}, { AUDIT_URL: 'http://x' }));
});
