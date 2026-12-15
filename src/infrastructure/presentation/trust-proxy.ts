import { timingSafeEqual } from 'crypto';

/**
 * Safely resolves Express `trust proxy` configuration so untrusted callers
 * cannot spoof X-Forwarded-For directly. Never returns unrestricted `true`.
 */
export function resolveTrustProxy(
  envValue: string | undefined,
  proxyEnabled: boolean,
): boolean | number | string {
  const trimmed = (envValue ?? '').trim();
  if (trimmed !== '') {
    const lower = trimmed.toLowerCase();
    if (lower === 'false' || lower === '0' || lower === 'off') {
      return false;
    }
    if (lower === 'true' || lower === 'on') {
      return 'loopback, linklocal, uniquelocal';
    }
    if (/^\d+$/.test(trimmed)) {
      const hops = Number.parseInt(trimmed, 10);
      return hops > 0 ? hops : false;
    }
    return trimmed;
  }

  return proxyEnabled ? 1 : false;
}

/**
 * Checks whether a request carries a valid shared internal auth token
 * (`NETPLAY_INTERNAL_TOKEN`) for trusted backend services such as
 * Demonware/presence bridges.
 */
export function isTrustedInternalRequest(req?: {
  headers?: Record<string, string | string[] | undefined>;
}): boolean {
  const expected = (process.env.NETPLAY_INTERNAL_TOKEN || '').trim();
  if (!expected || !req?.headers) {
    return false;
  }

  const raw = req.headers['x-internal-auth'];
  const provided = Array.isArray(raw) ? raw[0] : raw;
  if (!provided || typeof provided !== 'string') {
    return false;
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}
