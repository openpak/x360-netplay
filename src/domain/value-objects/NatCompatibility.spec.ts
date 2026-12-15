import { describe, it, expect } from '@jest/globals';
import {
  isNatCompatible,
  isSameLan,
  normalizeNatType,
  XOnlineNatType,
} from './NatCompatibility';
import {
  isTrustedInternalRequest,
  resolveTrustProxy,
} from 'src/infrastructure/presentation/trust-proxy';

describe('NatCompatibility', () => {
  it('enforces XONLINE_NAT_* matrix and fail-open on unknown', () => {
    expect(isNatCompatible(XOnlineNatType.OPEN, XOnlineNatType.STRICT, false)).toBe(true);
    expect(isNatCompatible(XOnlineNatType.STRICT, XOnlineNatType.OPEN, false)).toBe(true);
    expect(isNatCompatible(XOnlineNatType.MODERATE, XOnlineNatType.MODERATE, false)).toBe(true);

    expect(isNatCompatible(XOnlineNatType.STRICT, XOnlineNatType.STRICT, false)).toBe(false);
    expect(isNatCompatible(XOnlineNatType.STRICT, XOnlineNatType.MODERATE, false)).toBe(false);
    expect(isNatCompatible(XOnlineNatType.MODERATE, XOnlineNatType.STRICT, false)).toBe(false);

    // Unknown / 0 / invalid fails open
    expect(isNatCompatible(XOnlineNatType.UNKNOWN, XOnlineNatType.STRICT, false)).toBe(true);
    expect(isNatCompatible(XOnlineNatType.STRICT, undefined, false)).toBe(true);
    expect(normalizeNatType(99)).toBe(XOnlineNatType.UNKNOWN);
  });

  it('applies same-LAN exception safely without CGNAT false positives', () => {
    // Matching public IP + matching local /24 -> same LAN
    expect(
      isSameLan('203.0.113.10', '203.0.113.10', '192.168.1.5', '192.168.1.25'),
    ).toBe(true);
    expect(isNatCompatible(XOnlineNatType.STRICT, XOnlineNatType.STRICT, true)).toBe(true);

    // Matching public IP + different local /24 (CGNAT) -> NOT same LAN
    expect(
      isSameLan('203.0.113.10', '203.0.113.10', '192.168.1.5', '192.168.2.25'),
    ).toBe(false);

    // Matching public IP without separate local IPs -> same IP
    expect(isSameLan('203.0.113.10', '203.0.113.10')).toBe(true);

    // Distinct public IPs -> not same LAN
    expect(
      isSameLan('203.0.113.10', '198.51.100.20', '192.168.1.5', '192.168.1.25'),
    ).toBe(false);
  });
});

describe('trust-proxy & internal auth helpers', () => {
  it('never enables unrestricted trust proxy true', () => {
    expect(resolveTrustProxy(undefined, false)).toBe(false);
    expect(resolveTrustProxy(undefined, true)).toBe(1);
    expect(resolveTrustProxy('true', false)).toBe(
      'loopback, linklocal, uniquelocal',
    );
    expect(resolveTrustProxy('false', true)).toBe(false);
    expect(resolveTrustProxy('2', false)).toBe(2);
  });

  it('validates internal auth header strictly when NETPLAY_INTERNAL_TOKEN is set', () => {
    const prev = process.env.NETPLAY_INTERNAL_TOKEN;
    try {
      delete process.env.NETPLAY_INTERNAL_TOKEN;
      expect(isTrustedInternalRequest({ headers: { 'x-internal-auth': 'abc' } })).toBe(false);

      process.env.NETPLAY_INTERNAL_TOKEN = 'secret-token-123';
      expect(isTrustedInternalRequest({ headers: { 'x-internal-auth': 'wrong' } })).toBe(false);
      expect(isTrustedInternalRequest({ headers: { 'x-internal-auth': 'secret-token-123' } })).toBe(true);
    } finally {
      if (prev === undefined) {
        delete process.env.NETPLAY_INTERNAL_TOKEN;
      } else {
        process.env.NETPLAY_INTERNAL_TOKEN = prev;
      }
    }
  });
});
