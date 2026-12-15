import ipaddr from 'ipaddr.js';

export enum XOnlineNatType {
  UNKNOWN = 0,
  OPEN = 1,
  MODERATE = 2,
  STRICT = 3,
}

export function normalizeNatType(
  value?: number | string | null,
): XOnlineNatType {
  if (typeof value === 'number') {
    if (
      value === XOnlineNatType.OPEN ||
      value === XOnlineNatType.MODERATE ||
      value === XOnlineNatType.STRICT
    ) {
      return value;
    }
    return XOnlineNatType.UNKNOWN;
  }

  if (typeof value === 'string') {
    switch (value.trim().toLowerCase()) {
      case '1':
      case 'open':
        return XOnlineNatType.OPEN;
      case '2':
      case 'moderate':
        return XOnlineNatType.MODERATE;
      case '3':
      case 'strict':
        return XOnlineNatType.STRICT;
      default:
        return XOnlineNatType.UNKNOWN;
    }
  }

  return XOnlineNatType.UNKNOWN;
}

function getHeaderString(
  headers: Record<string, string | string[] | undefined> | undefined,
  names: string[],
): string | undefined {
  if (!headers) {
    return undefined;
  }
  for (const name of names) {
    const val = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(val)) {
      if (val[0]) return val[0];
    } else if (typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  return undefined;
}

export function extractNatType(
  bodyNat?: number | string | null,
  headers?: Record<string, string | string[] | undefined>,
): XOnlineNatType {
  const fromBody = normalizeNatType(bodyNat);
  if (fromBody !== XOnlineNatType.UNKNOWN) {
    return fromBody;
  }
  const fromHeader = getHeaderString(headers, [
    'x-nat-type',
    'x-x360-nat-type',
    'x-xonline-nat-type',
  ]);
  return normalizeNatType(fromHeader);
}

export function extractLocalAddress(
  bodyLocal?: string | null,
  headers?: Record<string, string | string[] | undefined>,
): string | undefined {
  if (typeof bodyLocal === 'string' && bodyLocal.trim() !== '') {
    return normalizeIpv4(bodyLocal);
  }
  const fromHeader = getHeaderString(headers, [
    'x-local-address',
    'x-lan-address',
  ]);
  return fromHeader ? normalizeIpv4(fromHeader) : undefined;
}

export function normalizeIpv4(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const parsed = ipaddr.process(trimmed);
    const str = parsed.toString();
    if (str === '0.0.0.0' || str === '::') {
      return undefined;
    }
    return str;
  } catch {
    return undefined;
  }
}

function parseIpv4Octets(ip?: string): [number, number, number, number] | null {
  if (!ip) return null;
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isPrivateIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    a === 127
  );
}

function sameSubnet24(
  a: [number, number, number, number],
  b: [number, number, number, number],
): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function isSameLan(
  hostPublicIp?: string,
  clientPublicIp?: string,
  hostLocalIp?: string,
  clientLocalIp?: string,
): boolean {
  const hPub = normalizeIpv4(hostPublicIp);
  const cPub = normalizeIpv4(clientPublicIp);
  const hLan = normalizeIpv4(hostLocalIp);
  const cLan = normalizeIpv4(clientLocalIp);

  if (hPub && cPub && hPub === cPub) {
    if (hLan && cLan) {
      if (hLan === cLan) {
        return true;
      }
      const hOct = parseIpv4Octets(hLan);
      const cOct = parseIpv4Octets(cLan);
      return Boolean(hOct && cOct && sameSubnet24(hOct, cOct));
    }
    // Same observed IP when neither side supplied a separate local LAN address.
    if (!hLan && !cLan) {
      return true;
    }
    return false;
  }

  // Direct LAN/private-network case without distinct public IPs
  const hPubOct = parseIpv4Octets(hPub);
  const cPubOct = parseIpv4Octets(cPub);
  if (
    hPubOct &&
    cPubOct &&
    isPrivateIpv4(hPubOct) &&
    isPrivateIpv4(cPubOct) &&
    sameSubnet24(hPubOct, cPubOct)
  ) {
    return true;
  }

  return false;
}

export function isNatCompatible(
  hostNat?: number | string | null,
  clientNat?: number | string | null,
  sameLan: boolean = false,
): boolean {
  if (sameLan) {
    return true;
  }
  const h = normalizeNatType(hostNat);
  const c = normalizeNatType(clientNat);
  if (h === XOnlineNatType.UNKNOWN || c === XOnlineNatType.UNKNOWN) {
    return true;
  }
  if (
    h === XOnlineNatType.STRICT &&
    (c === XOnlineNatType.MODERATE || c === XOnlineNatType.STRICT)
  ) {
    return false;
  }
  if (
    c === XOnlineNatType.STRICT &&
    (h === XOnlineNatType.MODERATE || h === XOnlineNatType.STRICT)
  ) {
    return false;
  }
  return true;
}
