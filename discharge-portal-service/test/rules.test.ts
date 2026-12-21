import assert from 'node:assert/strict';
import test from 'node:test';
import { canRead, canWrite } from '../src/rules';

test('clinical staff can read any discharge record', () => {
  for (const role of ['admin', 'doctor', 'nurse']) {
    assert.equal(canRead({ role, patientId: '' }, 'P-1'), true);
  }
});

test('a patient can read only their own record', () => {
  assert.equal(canRead({ role: 'patient', patientId: 'P-1' }, 'P-1'), true);
  assert.equal(canRead({ role: 'patient', patientId: 'P-1' }, 'P-2'), false);
  assert.equal(canRead({ role: 'patient', patientId: '' }, ''), false);
});

test('anonymous and unknown roles cannot read', () => {
  assert.equal(canRead({ role: '', patientId: '' }, 'P-1'), false);
  assert.equal(canRead({ role: 'visitor', patientId: 'P-1' }, 'P-1'), false);
});

test('only doctors can write', () => {
  assert.equal(canWrite({ role: 'doctor', patientId: '' }), true);
  for (const role of ['admin', 'nurse', 'patient', '']) {
    assert.equal(canWrite({ role, patientId: '' }), false);
  }
});
