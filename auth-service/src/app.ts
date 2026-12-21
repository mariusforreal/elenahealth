import * as bcrypt from 'bcryptjs';
import express, { NextFunction, Request, Response } from 'express';
import * as jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import { Config } from './config';
import { extractToken, hashToken, newRefreshToken, parseCookies, refreshCookie } from './tokens';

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
        'SELECT id, email, name, role, patient_id, password_hash FROM users WHERE email = $1',
        [email.trim().toLowerCase()],
      );
      const row = result.rows[0] as (UserRow & { password_hash: string }) | undefined;
      const ok = await bcrypt.compare(password, row ? row.password_hash : dummyHash);
      if (!row || !ok) {
        res.status(401).json({ detail: 'Invalid credentials' });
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
        'SELECT id, email, name, role, patient_id FROM users WHERE id = $1',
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

  app.use((_req, res) => {
    res.status(404).json({ detail: 'Not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ detail: 'Internal error' });
  });

  return app;
}
