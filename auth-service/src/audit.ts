import { timingSafeEqual } from 'node:crypto';
import { Pool } from 'pg';

export interface AuditEntry {
  actorId: string;
  actorRole: string;
  service: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
}

export interface AuditQuery {
  limit: number;
  offset: number;
  service: string;
  action: string;
  q: string;
}

const SAFE = /^[a-z0-9][a-z0-9._-]{0,59}$/;

/** Constant-time comparison of the shared key the other services present. */
export function keyMatches(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** Validates an event posted by another service. Returns null when it is malformed. */
export function parseEntry(body: unknown): AuditEntry | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const service = text(b.service, 60);
  const action = text(b.action, 60);
  if (!SAFE.test(service) || !SAFE.test(action)) {
    return null;
  }
  let detail: Record<string, unknown> = {};
  if (b.detail && typeof b.detail === 'object' && !Array.isArray(b.detail)) {
    detail = JSON.stringify(b.detail).length <= 2000 ? (b.detail as Record<string, unknown>) : { truncated: true };
  }
  return {
    actorId: text(b.actorId, 80),
    actorRole: text(b.actorRole, 20),
    service,
    action,
    target: text(b.target, 200),
    detail,
  };
}

/** Writes one event. Auditing must never break the request it describes, so failures are only logged. */
export async function record(pool: Pool, e: Omit<AuditEntry, 'detail'> & { detail?: Record<string, unknown> }): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_log (actor_id, actor_role, service, action, target, detail)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [e.actorId, e.actorRole, e.service, e.action, e.target, JSON.stringify(e.detail ?? {})],
    );
  } catch (err) {
    console.error('audit write failed', err);
  }
}

function clampInt(v: unknown, def: number, min: number, max: number): number {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

export function parseAuditQuery(q: Record<string, unknown>): AuditQuery {
  return {
    limit: clampInt(q.limit, 50, 1, 200),
    offset: clampInt(q.offset, 0, 0, 1_000_000),
    service: SAFE.test(text(q.service, 60)) ? text(q.service, 60) : '',
    action: SAFE.test(text(q.action, 60)) ? text(q.action, 60) : '',
    q: text(q.q, 100).trim(),
  };
}

export const likePattern = (s: string): string => '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%';

export async function listAudit(pool: Pool, query: AuditQuery): Promise<{ total: number; items: unknown[] }> {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown): void => {
    params.push(value);
    where.push(sql.replace('?', '$' + params.length));
  };
  if (query.service) {
    add('a.service = ?', query.service);
  }
  if (query.action) {
    add('a.action = ?', query.action);
  }
  if (query.q) {
    params.push(likePattern(query.q));
    const p = '$' + params.length;
    where.push(`(a.target ILIKE ${p} OR a.action ILIKE ${p} OR u.name ILIKE ${p} OR u.email ILIKE ${p})`);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const from = 'FROM audit_log a LEFT JOIN users u ON u.id::text = a.actor_id ' + clause;
  const total = await pool.query(`SELECT count(*)::int AS n ${from}`, params);
  const rows = await pool.query(
    `SELECT a.id, a.ts, a.actor_id, a.actor_role, a.service, a.action, a.target, a.detail,
            u.name AS actor_name, u.email AS actor_email
     ${from} ORDER BY a.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return {
    total: total.rows[0].n as number,
    items: rows.rows.map((r) => ({
      id: Number(r.id),
      ts: r.ts,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      actorName: r.actor_name,
      actorEmail: r.actor_email,
      service: r.service,
      action: r.action,
      target: r.target,
      detail: r.detail,
    })),
  };
}
