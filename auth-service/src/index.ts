import { Pool } from 'pg';
import { createApp } from './app';
import { loadConfig } from './config';
import { migrate, seedDemo, waitForDb } from './db';

async function main(): Promise<void> {
  const cfg = loadConfig();
  const pool = new Pool({ connectionString: cfg.databaseUrl, max: 10 });
  await waitForDb(pool);
  await migrate(pool);
  if (cfg.seedDemo) {
    await seedDemo(pool, cfg.demoPassword);
  }
  const server = createApp(pool, cfg).listen(cfg.port, '0.0.0.0', () => {
    console.log(`auth-service listening on ${cfg.port}`);
  });
  const stop = (): void => {
    server.close(() => {
      void pool.end().then(() => process.exit(0));
    });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
