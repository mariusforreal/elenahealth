import { createHash, randomBytes } from 'node:crypto';

/**
 * Finds the access token for a request. The gateway forwards the Authorization header.
 * WebSocket handshakes cannot set headers, so `?token=` from X-Original-URI is accepted too.
 */
export function extractToken(
  authorization: string | undefined,
  originalUri: string | undefined,
): string | null {
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (match) {
      return match[1].trim();
    }
  }
  if (originalUri) {
    const q = originalUri.indexOf('?');
    if (q >= 0) {
      const token = new URLSearchParams(originalUri.slice(q + 1)).get('token');
      if (token) {
        return token;
      }
    }
  }
  return null;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) {
    return out;
  }
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
  }
  return out;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newRefreshToken(): string {
  return randomBytes(48).toString('hex');
}

export function refreshCookie(value: string, maxAgeSeconds: number, domain: string): string {
  const parts = [
    `refresh=${value}`,
    'Path=/api/auth',
    'HttpOnly',
    'Secure',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (domain) {
    parts.push(`Domain=${domain}`);
  }
  return parts.join('; ');
}
