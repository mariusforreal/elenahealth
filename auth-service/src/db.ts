import * as bcrypt from 'bcryptjs';
import { Pool } from 'pg';

export async function waitForDb(pool: Pool, attempts = 30): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i >= attempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

export async function migrate(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text UNIQUE NOT NULL,
      name text NOT NULL,
      role text NOT NULL,
      patient_id text,
      password_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      token_hash text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL,
      revoked boolean NOT NULL DEFAULT false
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS audit_log (
      id bigserial PRIMARY KEY,
      ts timestamptz NOT NULL DEFAULT now(),
      actor_id text NOT NULL DEFAULT '',
      actor_role text NOT NULL DEFAULT '',
      service text NOT NULL,
      action text NOT NULL,
      target text NOT NULL DEFAULT '',
      detail jsonb NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE INDEX IF NOT EXISTS audit_log_ts_idx ON audit_log (ts DESC);
    CREATE INDEX IF NOT EXISTS audit_log_action_idx ON audit_log (action);
  `);
}

const DEMO_USERS = [
  { email: 'admin@elenahealth.demo', name: 'Alex Admin', role: 'admin', patientId: null },
  { email: 'doctor@elenahealth.demo', name: 'Dr. Dana Doctor', role: 'doctor', patientId: null },
  { email: 'nurse@elenahealth.demo', name: 'Nico Nurse', role: 'nurse', patientId: null },
  { email: 'patient@elenahealth.demo', name: 'Pat Patient', role: 'patient', patientId: 'P-1001' },
];

export async function seedDemo(pool: Pool, password: string): Promise<void> {
  if (password.length < 10) {
    console.warn('SEED_DEMO is true but DEMO_PASSWORD is shorter than 10 characters; skipping seed');
    return;
  }
  const hash = await bcrypt.hash(password, 10);
  for (const u of DEMO_USERS) {
    await pool.query(
      `INSERT INTO users (email, name, role, patient_id, password_hash)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING`,
      [u.email, u.name, u.role, u.patientId, hash],
    );
  }
}
