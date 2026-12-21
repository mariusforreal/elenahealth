export interface Config {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  cookieDomain: string;
  accessTtl: number;
  refreshTtlDays: number;
  seedDemo: boolean;
  demoPassword: string;
  auditKey: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters');
  }
  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }
  const auditKey = env.AUDIT_KEY ?? '';
  if (auditKey.length < 16) {
    throw new Error('AUDIT_KEY must be at least 16 characters');
  }
  return {
    auditKey,
    port: Number(env.PORT ?? 3000),
    databaseUrl,
    jwtSecret,
    cookieDomain: env.COOKIE_DOMAIN ?? '',
    accessTtl: Number(env.ACCESS_TTL_SECONDS ?? 600),
    refreshTtlDays: Number(env.REFRESH_TTL_DAYS ?? 7),
    seedDemo: (env.SEED_DEMO ?? 'false') === 'true',
    demoPassword: env.DEMO_PASSWORD ?? '',
  };
}
