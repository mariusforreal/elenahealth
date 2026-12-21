/** The only thing auditing needs from a request: a header lookup (Express requests satisfy this). */
export interface HeaderSource {
  header(name: string): string | undefined;
}

export interface AuditEvent {
  service: string;
  action: string;
  target: string;
  actorId: string;
  actorRole: string;
  detail: Record<string, unknown>;
}

/** Builds the event for a request; the actor comes from the identity headers the gateway sets. */
export function buildEvent(
  req: HeaderSource,
  action: string,
  target: string,
  detail: Record<string, unknown> = {},
): AuditEvent {
  return {
    service: 'discharge',
    action,
    target,
    actorId: req.header('x-user-id') ?? '',
    actorRole: req.header('x-user-role') ?? '',
    detail,
  };
}

/** Fire-and-forget: auditing never breaks (or delays) the request it describes. */
export function audit(
  req: HeaderSource,
  action: string,
  target: string,
  detail: Record<string, unknown> = {},
  env: NodeJS.ProcessEnv = process.env,
): void {
  const url = env.AUDIT_URL;
  const key = env.AUDIT_KEY;
  if (!url || !key) {
    return;
  }
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Audit-Key': key },
    body: JSON.stringify(buildEvent(req, action, target, detail)),
    signal: AbortSignal.timeout(3000),
  }).catch((err: unknown) => console.warn('audit event not delivered:', err instanceof Error ? err.message : err));
}
