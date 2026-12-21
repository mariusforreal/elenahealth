import express, { Request } from 'express';
import { Pool } from 'pg';
import { audit } from './audit';
import { Caller, canRead, canWrite } from './rules';

const port = Number(process.env.PORT ?? 3000);
const databaseUrl = process.env.DATABASE_URL ?? '';
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required');
}
const pool = new Pool({ connectionString: databaseUrl, max: 10 });

const caller = (req: Request): Caller => ({
  role: req.header('x-user-role') ?? '',
  patientId: req.header('x-patient-id') ?? '',
});

async function init(): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS discharges (
          id serial PRIMARY KEY,
          patient_id text NOT NULL,
          summary text NOT NULL,
          instructions text NOT NULL DEFAULT '',
          issued_by text NOT NULL,
          issued_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS discharges_patient_idx ON discharges (patient_id);
      `);
      return;
    } catch (err) {
      if (i >= 30) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

app.get('/api/discharge/patients/:patientId', async (req, res) => {
  if (!canRead(caller(req), req.params.patientId)) {
    res.status(403).json({ detail: 'Forbidden' });
    return;
  }
  const result = await pool.query(
    'SELECT * FROM discharges WHERE patient_id = $1 ORDER BY issued_at DESC',
    [req.params.patientId],
  );
  if (caller(req).role !== 'patient') {
    audit(req, 'record.view', req.params.patientId, { section: 'discharge' });
  }
  res.json(result.rows);
});

app.post('/api/discharge/', async (req, res) => {
  if (!canWrite(caller(req))) {
    res.status(403).json({ detail: 'Only doctors can issue discharge summaries' });
    return;
  }
  const { patientId, summary, instructions } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof patientId !== 'string' || !patientId || typeof summary !== 'string' || !summary) {
    res.status(400).json({ detail: 'patientId and summary are required' });
    return;
  }
  const result = await pool.query(
    `INSERT INTO discharges (patient_id, summary, instructions, issued_by)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [patientId, summary, typeof instructions === 'string' ? instructions : '', req.header('x-user-id') ?? ''],
  );
  audit(req, 'discharge.issue', patientId);
  res.status(201).json(result.rows[0]);
});

app.use((_req, res) => {
  res.status(404).json({ detail: 'Not found' });
});

init()
  .then(() => {
    app.listen(port, '0.0.0.0', () => console.log(`discharge-portal-service listening on ${port}`));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
