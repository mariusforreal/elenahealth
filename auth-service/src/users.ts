export const ROLES = ['admin', 'doctor', 'nurse', 'patient'] as const;
export type Role = (typeof ROLES)[number];

export interface NewUser {
  email: string;
  name: string;
  role: Role;
  patientId: string | null;
  password: string;
}

export interface UserChanges {
  name?: string;
  role?: Role;
  patientId?: string | null;
  active?: boolean;
  password?: string;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 10;

export function parsePasswordChange(body: unknown): Result<{ current: string; next: string }> {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.current !== 'string' || !b.current || b.current.length > 200) {
    return { ok: false, error: 'current password is required' };
  }
  const next = checkPassword(b.next);
  if (!next) {
    return { ok: false, error: `new password must be ${MIN_PASSWORD}-200 characters` };
  }
  if (next === b.current) {
    return { ok: false, error: 'new password must be different from the current one' };
  }
  return { ok: true, value: { current: b.current, next } };
}

export function isRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as readonly string[]).includes(v);
}

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') {
    return null;
  }
  const t = v.trim();
  return t.length >= 1 && t.length <= max ? t : null;
}

function checkPassword(v: unknown): string | null {
  return typeof v === 'string' && v.length >= MIN_PASSWORD && v.length <= 200 ? v : null;
}

/** A patient account must be linked to a patient record; staff accounts must not be. */
export function patientIdFor(role: Role, raw: unknown): Result<string | null> {
  if (role === 'patient') {
    const id = cleanText(raw, 40);
    return id ? { ok: true, value: id } : { ok: false, error: 'patientId is required for patient accounts' };
  }
  if (raw !== undefined && raw !== null && raw !== '') {
    return { ok: false, error: 'patientId is only allowed for patient accounts' };
  }
  return { ok: true, value: null };
}

export function parseNewUser(body: unknown): Result<NewUser> {
  const b = (body ?? {}) as Record<string, unknown>;
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 200) {
    return { ok: false, error: 'a valid email is required' };
  }
  const name = cleanText(b.name, 120);
  if (!name) {
    return { ok: false, error: 'name is required (max 120 characters)' };
  }
  if (!isRole(b.role)) {
    return { ok: false, error: 'role must be one of: ' + ROLES.join(', ') };
  }
  const password = checkPassword(b.password);
  if (!password) {
    return { ok: false, error: `password must be ${MIN_PASSWORD}-200 characters` };
  }
  const pid = patientIdFor(b.role, b.patientId);
  if (!pid.ok) {
    return pid;
  }
  return { ok: true, value: { email, name, role: b.role, patientId: pid.value, password } };
}

/** Validates a partial update. `current` is the stored role, used to validate patientId changes. */
export function parseChanges(body: unknown, current: Role): Result<UserChanges> {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: UserChanges = {};
  if (b.name !== undefined) {
    const name = cleanText(b.name, 120);
    if (!name) {
      return { ok: false, error: 'name must be 1-120 characters' };
    }
    out.name = name;
  }
  if (b.role !== undefined) {
    if (!isRole(b.role)) {
      return { ok: false, error: 'role must be one of: ' + ROLES.join(', ') };
    }
    out.role = b.role;
  }
  if (b.active !== undefined) {
    if (typeof b.active !== 'boolean') {
      return { ok: false, error: 'active must be true or false' };
    }
    out.active = b.active;
  }
  if (b.password !== undefined) {
    const password = checkPassword(b.password);
    if (!password) {
      return { ok: false, error: `password must be ${MIN_PASSWORD}-200 characters` };
    }
    out.password = password;
  }
  if (out.role !== undefined || b.patientId !== undefined) {
    const pid = patientIdFor(out.role ?? current, b.patientId);
    if (!pid.ok) {
      return pid;
    }
    out.patientId = pid.value;
    out.role = out.role ?? current;
  }
  if (Object.keys(out).length === 0) {
    return { ok: false, error: 'nothing to update' };
  }
  return { ok: true, value: out };
}
