import * as bcrypt from 'bcryptjs';
import express, { NextFunction, Request, Response } from 'express';
import * as jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import { Config } from './config';
import { extractToken, hashToken, newRefreshToken, parseCookies, refreshCookie } from './tokens';
import { parseChanges, parseNewUser, Role } from './users';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  patient_id: string | null;
}

type Handler = (req: Request, res: Response) => Promise<void>;

const wrap =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res).catch(next);
  };

const publicUser = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  patientId: u.patient_id,
});

export function createApp(pool: Pool, cfg: Config): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  // Compared against when the e-mail is unknown, so response time does not reveal valid accounts.
  const dummyHash = bcrypt.hashSync('not-a-real-password', 10);

  async function issueSession(res: Response, user: UserRow): Promise<void> {
    const claims: Record<string, string> = { role: user.role };
    if (user.patient_id) {
      claims.pid = user.patient_id;
    }
    const accessToken = jwt.sign(claims, cfg.jwtSecret, {
      algorithm: 'HS256',
      subject: user.id,
      expiresIn: cfg.accessTtl,
    });
    const refresh = newRefreshToken();
    const maxAge = cfg.refreshTtlDays * 86400;
    await pool.query(
      `INSERT INTO refresh_tokens (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + ($3 || ' seconds')::interval)`,
      [hashToken(refresh), user.id, String(maxAge)],
    );
    res.setHeader('Set-Cookie', refreshCookie(refresh, maxAge, cfg.cookieDomain));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ accessToken, expiresIn: cfg.accessTtl, user: publicUser(user) });
  }

  app.get(
    '/health',
    wrap(async (_req, res) => {
      try {
        await pool.query('SELECT 1');
        res.json({ status: 'ok' });
      } catch {
        res.status(503).json({ status: 'unavailable' });
      }
    }),
  );

  // Called by the gateway (auth_request) for every protected route.
  app.get('/auth/verify', (req: Request, res: Response) => {
    const token = extractToken(req.header('authorization'), req.header('x-original-uri'));
    if (!token) {
      res.status(401).end();
      return;
    }
    try {
      const claims = jwt.verify(token, cfg.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      if (typeof claims.sub !== 'string' || typeof claims.role !== 'string') {
        res.status(401).end();
        return;
      }
      res.set({
        'X-User-Id': claims.sub,
        'X-User-Role': claims.role,
        'X-Patient-Id': typeof claims.pid === 'string' ? claims.pid : '',
      });
      res.status(204).end();
    } catch {
      res.status(401).end();
    }
  });

  app.post(
    '/api/auth/login',
    wrap(async (req, res) => {
      const { email, password } = (req.body ?? {}) as { email?: unknown; password?: unknown };
      if (typeof email !== 'string' || typeof password !== 'string' || !email || !password || password.length > 200) {
        res.status(400).json({ detail: 'email and password are required' });
        return;
      }
      const result = await pool.query(
        'SELECT id, email, name, role, patient_id, password_hash, active FROM users WHERE email = $1',
        [email.trim().toLowerCase()],
      );
      const row = result.rows[0] as (UserRow & { password_hash: string; active: boolean }) | undefined;
      const ok = await bcrypt.compare(password, row ? row.password_hash : dummyHash);
      if (!row || !ok) {
        res.status(401).json({ detail: 'Invalid credentials' });
        return;
      }
      if (!row.active) {
        res.status(403).json({ detail: 'This account has been deactivated' });
        return;
      }
      await issueSession(res, row);
    }),
  );

  app.post(
    '/api/auth/refresh',
    wrap(async (req, res) => {
      const token = parseCookies(req.header('cookie')).refresh;
      if (!token) {
        res.status(401).json({ detail: 'No session' });
        return;
      }
      // Rotation: the old token is revoked atomically, so it can be used only once.
      const revoked = await pool.query(
        `UPDATE refresh_tokens SET revoked = true
         WHERE token_hash = $1 AND NOT revoked AND expires_at > now()
         RETURNING user_id`,
        [hashToken(token)],
      );
      if (revoked.rowCount === 0) {
        res.status(401).json({ detail: 'Session expired' });
        return;
      }
      const user = await pool.query(
        'SELECT id, email, name, role, patient_id FROM users WHERE id = $1 AND active',
        [revoked.rows[0].user_id],
      );
      if (user.rowCount === 0) {
        res.status(401).json({ detail: 'Session expired' });
        return;
      }
      await issueSession(res, user.rows[0] as UserRow);
    }),
  );

  app.post(
    '/api/auth/logout',
    wrap(async (req, res) => {
      const token = parseCookies(req.header('cookie')).refresh;
      if (token) {
        await pool.query('UPDATE refresh_tokens SET revoked = true WHERE token_hash = $1', [hashToken(token)]);
      }
      res.setHeader('Set-Cookie', refreshCookie('', 0, cfg.cookieDomain));
      res.status(204).end();
    }),
  );

  app.get(
    '/api/auth/me',
    wrap(async (req, res) => {
      const id = req.header('x-user-id');
      if (!id) {
        res.status(401).json({ detail: 'Unauthorized' });
        return;
      }
      const result = await pool.query(
        'SELECT id, email, name, role, patient_id FROM users WHERE id = $1',
        [id],
      );
      if (result.rowCount === 0) {
        res.status(404).json({ detail: 'User not found' });
        return;
      }
      res.json(publicUser(result.rows[0] as UserRow));
    }),
  );

  // ---- Admin user management. The gateway has already verified the token and set X-User-Role.
  const adminOnly = (req: Request, res: Response): boolean => {
    if (req.header('x-user-role') !== 'admin') {
      res.status(403).json({ detail: 'Forbidden' });
      return false;
    }
    return true;
  };
  const USER_COLUMNS = 'id, email, name, role, patient_id, active, created_at';
  const adminUser = (u: UserRow & { active: boolean; created_at: string }) => ({
    ...publicUser(u),
    active: u.active,
    createdAt: u.created_at,
  });

  app.get(
    '/api/auth/users',
    wrap(async (req, res) => {
      if (!adminOnly(req, res)) {
        return;
      }
      const result = await pool.query(`SELECT ${USER_COLUMNS} FROM users ORDER BY name, email`);
      res.json(result.rows.map(adminUser));
    }),
  );

  app.post(
    '/api/auth/users',
    wrap(async (req, res) => {
      if (!adminOnly(req, res)) {
        return;
      }
      const parsed = parseNewUser(req.body);
      if (!parsed.ok) {
        res.status(400).json({ detail: parsed.error });
        return;
      }
      const u = parsed.value;
      const hash = await bcrypt.hash(u.password, 10);
      try {
        const result = await pool.query(
          `INSERT INTO users (email, name, role, patient_id, password_hash) VALUES ($1, $2, $3, $4, $5)
           RETURNING ${USER_COLUMNS}`,
          [u.email, u.name, u.role, u.patientId, hash],
        );
        res.status(201).json(adminUser(result.rows[0]));
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          res.status(409).json({ detail: 'A user with that email already exists' });
          return;
        }
        throw err;
      }
    }),
  );

  app.patch(
    '/api/auth/users/:id',
    wrap(async (req, res) => {
      if (!adminOnly(req, res)) {
        return;
      }
      const id = req.params.id;
      if (!UUID.test(id)) {
        res.status(404).json({ detail: 'User not found' });
        return;
      }
      const existing = await pool.query('SELECT role FROM users WHERE id = $1', [id]);
      if (existing.rowCount === 0) {
        res.status(404).json({ detail: 'User not found' });
        return;
      }
      const parsed = parseChanges(req.body, existing.rows[0].role as Role);
      if (!parsed.ok) {
        res.status(400).json({ detail: parsed.error });
        return;
      }
      const c = parsed.value;
      // An admin cannot lock themselves out by deactivating or demoting their own account.
      if (id === req.header('x-user-id') && (c.active === false || (c.role !== undefined && c.role !== 'admin'))) {
        res.status(409).json({ detail: 'You cannot deactivate or demote your own account' });
        return;
      }
      const hash = c.password ? await bcrypt.hash(c.password, 10) : null;
      const result = await pool.query(
        `UPDATE users SET name = COALESCE($1, name), role = COALESCE($2, role),
           patient_id = CASE WHEN $3::boolean THEN $4 ELSE patient_id END,
           active = COALESCE($5, active), password_hash = COALESCE($6, password_hash)
         WHERE id = $7 RETURNING ${USER_COLUMNS}`,
        [c.name ?? null, c.role ?? null, c.patientId !== undefined, c.patientId ?? null, c.active ?? null, hash, id],
      );
      // Deactivation and password resets end every existing session.
      if (c.active === false || c.password) {
        await pool.query('UPDATE refresh_tokens SET revoked = true WHERE user_id = $1', [id]);
      }
      res.json(adminUser(result.rows[0]));
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({ detail: 'Not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ detail: 'Internal error' });
  });

  return app;
}
