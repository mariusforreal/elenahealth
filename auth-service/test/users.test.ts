import assert from 'node:assert/strict';
import test from 'node:test';
import { isRole, parseChanges, parseNewUser, patientIdFor } from '../src/users';

const valid = { email: ' New.User@Example.com ', name: ' New User ', role: 'nurse', password: 'longenough1' };

test('parseNewUser normalises a valid staff account', () => {
  const r = parseNewUser(valid);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.email, 'new.user@example.com');
    assert.equal(r.value.name, 'New User');
    assert.equal(r.value.patientId, null);
  }
});

test('parseNewUser rejects bad email, name, role and short password', () => {
  assert.equal(parseNewUser({ ...valid, email: 'nope' }).ok, false);
  assert.equal(parseNewUser({ ...valid, name: '   ' }).ok, false);
  assert.equal(parseNewUser({ ...valid, role: 'superuser' }).ok, false);
  assert.equal(parseNewUser({ ...valid, password: 'short' }).ok, false);
  assert.equal(parseNewUser(undefined).ok, false);
});

test('patient accounts need a patientId, staff accounts must not have one', () => {
  assert.equal(parseNewUser({ ...valid, role: 'patient' }).ok, false);
  assert.equal(parseNewUser({ ...valid, role: 'patient', patientId: 'P-1001' }).ok, true);
  assert.equal(parseNewUser({ ...valid, role: 'doctor', patientId: 'P-1001' }).ok, false);
  assert.deepEqual(patientIdFor('admin', ''), { ok: true, value: null });
});

test('isRole only accepts the four roles', () => {
  for (const role of ['admin', 'doctor', 'nurse', 'patient']) {
    assert.equal(isRole(role), true);
  }
  assert.equal(isRole('root'), false);
  assert.equal(isRole(undefined), false);
});

test('parseChanges requires at least one valid field', () => {
  assert.equal(parseChanges({}, 'nurse').ok, false);
  assert.equal(parseChanges({ name: '' }, 'nurse').ok, false);
  assert.equal(parseChanges({ active: 'yes' }, 'nurse').ok, false);
  assert.equal(parseChanges({ password: 'short' }, 'nurse').ok, false);
  const r = parseChanges({ active: false }, 'nurse');
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.value, { active: false });
  }
});

test('parseChanges validates patientId against the resulting role', () => {
  assert.equal(parseChanges({ role: 'patient' }, 'nurse').ok, false);
  const toPatient = parseChanges({ role: 'patient', patientId: 'P-1' }, 'nurse');
  assert.ok(toPatient.ok);
  const toStaff = parseChanges({ role: 'doctor' }, 'patient');
  assert.ok(toStaff.ok);
  if (toStaff.ok) {
    assert.equal(toStaff.value.patientId, null);
  }
  assert.equal(parseChanges({ patientId: 'P-1' }, 'nurse').ok, false);
  assert.equal(parseChanges({ patientId: 'P-2' }, 'patient').ok, true);
});
